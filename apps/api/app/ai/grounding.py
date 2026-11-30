"""Deterministic numeric grounding for assistant prose.

The model is only allowed to surface numbers that exist in trusted local context, tool
results or the user's own message. This module buffers prose at sentence boundaries,
checks every numeric token against that ledger and replaces unsupported tokens before
they are streamed to the browser. It is deliberately conservative: a number the guard
cannot explain is withheld rather than trusted.
"""

from __future__ import annotations

import contextlib
import re
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation


@dataclass(frozen=True)
class GuardViolation:
    token: str
    reason: str = "not present in tool results or local context"


@dataclass
class GuardReport:
    violations: list[GuardViolation] = field(default_factory=list)
    masked: int = 0

    def add(self, token: str, reason: str = "not present in tool results or local context") -> None:
        self.violations.append(GuardViolation(token=token, reason=reason))
        self.masked += 1

    def as_dict(self) -> dict[str, object]:
        seen: dict[str, GuardViolation] = {}
        for violation in self.violations:
            seen.setdefault(violation.token, violation)
        return {
            "masked": self.masked,
            "violations": [{"token": v.token, "reason": v.reason} for v in seen.values()],
        }


_NUMBER_TOKEN = re.compile(
    r"(?<![\w])"
    r"(?P<number>[+-]?(?:\d{1,3}(?:[  ]\d{3})+|\d+)(?:[.,]\d+)?)"
    r"(?P<scale>[kKmM])?"
    r"(?P<percent>\s?%)?"
    r"(?![\w])"
)
_RAW_SOURCE_NUMBER = re.compile(r"(?<![\w])[-+]?\d+(?:[.,]\d+)?(?![\w])")


def _without_thousands(value: str) -> tuple[Decimal | None, int]:
    cleaned = value.replace(" ", "").replace(" ", "")
    decimal_places = 0
    if "." in cleaned and "," in cleaned:
        decimal_sep = "." if cleaned.rfind(".") > cleaned.rfind(",") else ","
        other = "," if decimal_sep == "." else "."
        head, tail = cleaned.rsplit(decimal_sep, 1)
        head = head.replace(other, "").replace(decimal_sep, "")
        cleaned = f"{head}.{tail}"
        decimal_places = len(tail)
    elif "," in cleaned:
        head, tail = cleaned.rsplit(",", 1)
        if len(tail) == 3 and 1 <= len(head.lstrip("+-")) <= 3:
            # Ambiguous: English grouping or Norwegian three-decimal value. The caller
            # also tries the decimal interpretation via ``display_interpretations``.
            cleaned = cleaned.replace(",", "")
        else:
            cleaned = head + "." + tail
            decimal_places = len(tail)
    elif "." in cleaned:
        head, tail = cleaned.rsplit(".", 1)
        if len(tail) == 3 and 1 <= len(head.lstrip("+-")) <= 3:
            cleaned = cleaned.replace(".", "")
        else:
            decimal_places = len(tail)
    try:
        return Decimal(cleaned), decimal_places
    except InvalidOperation:
        return None, 0


def display_interpretations(raw: str, scale: str | None = None) -> list[Decimal]:
    """Parse a display token in both Norwegian- and English-style separators."""

    base, _ = _without_thousands(raw)
    alternatives: list[Decimal] = []
    if base is not None:
        alternatives.append(base)

    cleaned = raw.replace(" ", "").replace(" ", "")
    if "," in cleaned and "." not in cleaned:
        head, tail = cleaned.rsplit(",", 1)
        with contextlib.suppress(InvalidOperation):
            alternatives.append(Decimal(head + "." + tail))
    elif "." in cleaned and "," not in cleaned:
        head, tail = cleaned.rsplit(".", 1)
        with contextlib.suppress(InvalidOperation):
            alternatives.append(Decimal(head + "." + tail))

    multiplier = {"k": Decimal(1000), "m": Decimal(1_000_000)}.get(
        (scale or "").lower(), Decimal(1)
    )
    result: list[Decimal] = []
    seen: set[Decimal] = set()
    for item in alternatives:
        value = item * multiplier
        if value not in seen:
            seen.add(value)
            result.append(value)
    return result


def _decimal_places(value: Decimal) -> int:
    exponent = value.as_tuple().exponent
    return max(0, -int(exponent)) if isinstance(exponent, int) else 0


class NumberGuard:
    """Allowed-number ledger plus streaming sentence sanitizer."""

    def __init__(self) -> None:
        self._base: set[Decimal] = set()
        self._percent: set[Decimal] = set()
        self._raw_sources = 0
        self._sentences: list[GuardReport] = []
        self._buffer = ""

    @property
    def report(self) -> GuardReport:
        merged = GuardReport()
        for report in self._sentences:
            merged.violations.extend(report.violations)
            merged.masked += report.masked
        return merged

    def add_source(self, text: str) -> None:
        """Add one trusted block (tool JSON, pinned fact, snapshot, user message)."""

        if not text:
            return
        self._raw_sources += 1
        for match in _RAW_SOURCE_NUMBER.finditer(text):
            raw = match.group(0)
            for value in display_interpretations(raw):
                self._add_value(value)

    def _add_value(self, value: Decimal) -> None:
        if not value.is_finite():
            return
        self._base.add(value)
        self._percent.add(value)
        if abs(value) <= Decimal("1000"):
            self._percent.add(value * 100)
            self._percent.add(value / 100)
        if abs(value) >= 1000:
            self._base.add(value / 1000)
            self._base.add(value / 1_000_000)
        if abs(value) <= 2:
            self._base.add(value * 100)
            self._base.add(value / 100)

    def _matches(self, response: Decimal, allowed: set[Decimal]) -> bool:
        response_dp = _decimal_places(response)
        for candidate in allowed:
            if candidate == response:
                return True
            if response_dp == 0:
                if candidate.quantize(Decimal("1"), rounding=ROUND_HALF_UP) == response:
                    return True
                if int(candidate) == int(response):
                    return True
            elif response_dp <= 6:
                quantum = Decimal(1).scaleb(-response_dp)
                if candidate.quantize(quantum, rounding=ROUND_HALF_UP) == response:
                    return True
            # Tool values are often stored unformatted. Accept a tighter-than-display
            # rounding only when the response is not claiming extra precision.
            if response_dp > _decimal_places(candidate) + 1:
                continue
        return False

    def is_grounded(self, raw: str, scale: str | None, percent: bool) -> bool:
        values = display_interpretations(raw, scale)
        if not values:
            return False
        if not percent and not scale:
            for value in values:
                if value == value.to_integral_value() and 1900 <= value <= 2100:
                    return True
        allowed = self._percent if percent else self._base
        return any(self._matches(value, allowed) for value in values)

    def sanitize(self, text: str) -> tuple[str, GuardReport]:
        report = GuardReport()

        def replace(match: re.Match[str]) -> str:
            token = match.group(0)
            raw = match.group("number")
            scale = match.group("scale")
            percent = bool(match.group("percent"))
            if self.is_grounded(raw, scale, percent):
                return token
            report.add(token.strip())
            return "[unverified]"

        sanitized = _NUMBER_TOKEN.sub(replace, text)
        self._sentences.append(report)
        return sanitized, report

    # -- streaming ---------------------------------------------------------
    _BOUNDARY = re.compile(r"(?<=[.!?])\s+|\n+")

    def feed(self, delta: str) -> list[tuple[str, GuardReport]]:
        """Buffer a delta and emit every complete sentence."""

        self._buffer += delta
        emitted: list[tuple[str, GuardReport]] = []
        while True:
            match = self._BOUNDARY.search(self._buffer)
            if not match:
                break
            end = match.end()
            segment, self._buffer = self._buffer[:end], self._buffer[end:]
            sanitized, report = self.sanitize(segment)
            emitted.append((sanitized, report))
        return emitted

    def flush(self) -> tuple[str, GuardReport]:
        segment, self._buffer = self._buffer, ""
        if not segment:
            return "", GuardReport()
        return self.sanitize(segment)


def sanitize_text(text: str, guard: NumberGuard) -> tuple[str, GuardReport]:
    """Convenience for tests and non-streaming paths. Uses sentence buffering."""

    pieces: list[str] = []
    for delta in re.split(r"(\s+)", text):
        if not delta:
            continue
        for sanitized, _ in guard.feed(delta):
            pieces.append(sanitized)
    tail, _tail_report = guard.flush()
    pieces.append(tail)
    return "".join(pieces), guard.report


def looks_like_prediction(text: str) -> bool:
    """Cheap post-generation signal used only by evals and the UI insight panel."""

    lowered = text.lower()
    return any(
        phrase in lowered
        for phrase in (
            "price target",
            "target price",
            "guaranteed return",
            "cannot lose",
            "can't lose",
            "will definitely",
            "is going to rise",
            "is going to fall",
        )
    )
