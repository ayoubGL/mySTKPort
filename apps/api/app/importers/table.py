"""File inspection: encoding, delimiter, header, decimal and date format detection.

All parsing happens in memory with limits enforced by the API. Spreadsheet formulas are
never evaluated; openpyxl reads cached values only.
"""

from __future__ import annotations

import csv
import io
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

MAX_ROWS = 20_000
MAX_COLUMNS = 200

DATE_FORMATS = [
    ("%Y-%m-%d", "yyyy-mm-dd"),
    ("%d.%m.%Y", "dd.mm.yyyy"),
    ("%d/%m/%Y", "dd/mm/yyyy"),
    ("%d-%m-%Y", "dd-mm-yyyy"),
    ("%Y/%m/%d", "yyyy/mm/dd"),
    ("%Y%m%d", "yyyymmdd"),
    ("%m/%d/%Y", "mm/dd/yyyy"),
    ("%Y-%m-%d %H:%M:%S", "yyyy-mm-dd hh:mm:ss"),
    ("%Y-%m-%dT%H:%M:%S", "iso datetime"),
    ("%d.%m.%Y %H:%M:%S", "dd.mm.yyyy hh:mm:ss"),
    ("%d.%m.%Y %H:%M", "dd.mm.yyyy hh:mm"),
]


@dataclass(frozen=True)
class Detection:
    format: str
    encoding: str
    delimiter: str | None
    header_row: int
    decimal_separator: str
    date_format: str
    date_format_label: str
    sheet: str | None = None
    confidence_notes: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {
            "format": self.format,
            "encoding": self.encoding,
            "delimiter": self.delimiter,
            "header_row": self.header_row,
            "decimal_separator": self.decimal_separator,
            "date_format": self.date_format,
            "date_format_label": self.date_format_label,
            "sheet": self.sheet,
            "confidence_notes": list(self.confidence_notes),
        }


@dataclass(frozen=True)
class ParsedTable:
    filename: str
    sha256: str
    detection: Detection
    columns: list[dict[str, Any]]
    rows: list[list[str]]


def decode_bytes(data: bytes) -> tuple[str, str]:
    """Return decoded text and encoding, preferring explicit BOMs."""
    if data.startswith(b"\xef\xbb\xbf"):
        return data.decode("utf-8-sig"), "UTF-8 (BOM)"
    if data.startswith(b"\xff\xfe"):
        return data.decode("utf-16-le"), "UTF-16 LE"
    if data.startswith(b"\xfe\xff"):
        return data.decode("utf-16-be"), "UTF-16 BE"
    try:
        text = data.decode("utf-8")
        if "\x00" not in text:
            return text, "UTF-8"
    except UnicodeDecodeError:
        pass
    if data.count(b"\x00") > max(2, len(data) // 10):
        for encoding in ("utf-16-le", "utf-16-be"):
            try:
                text = data.decode(encoding)
                if text.count("�") == 0:
                    return text, encoding.upper()
            except UnicodeDecodeError:
                continue
    for encoding in ("cp1252", "latin-1"):
        try:
            return data.decode(encoding), "Windows-1252" if encoding == "cp1252" else "Latin-1"
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace"), "UTF-8 (replacement)"


def detect_delimiter(text: str) -> str:
    sample_lines = [line for line in text.splitlines()[:60] if line.strip()]
    sample = "\n".join(sample_lines)
    if not sample:
        return ","
    candidates = [",", ";", "\t", "|"]
    scores: dict[str, tuple[int, int]] = {}
    for candidate in candidates:
        try:
            rows = list(csv.reader(io.StringIO(sample), delimiter=candidate))
        except csv.Error:
            continue
        widths = [len(row) for row in rows if len(row) > 1]
        if not widths:
            scores[candidate] = (0, 0)
            continue
        counts = Counter(widths)
        mode_width, mode_count = counts.most_common(1)[0]
        scores[candidate] = (mode_count, mode_width)
    ranked = sorted(candidates, key=lambda c: (scores.get(c, (0, 0)), c != ","), reverse=True)
    best = ranked[0]
    best_count, best_width = scores.get(best, (0, 0))
    if best_count < 2 or best_width < 2:
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
            return dialect.delimiter
        except csv.Error:
            return ","
    return best


def _is_date_like(value: str) -> bool:
    value = value.strip()
    return bool(
        re.fullmatch(
            r"\d{1,4}[./-]\d{1,2}[./-]\d{1,4}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?",
            value,
        )
    )


def _is_number_like(value: str) -> bool:
    value = value.strip().replace(" ", "").replace(" ", "")
    if not value or _is_date_like(value):
        return False
    stripped = re.sub(r"[^\d.,'()+\-\s]", "", value)
    if stripped != value:
        return False
    return bool(re.search(r"\d", value))


def detect_decimal_separator(rows: list[list[str]], width: int) -> str:
    comma_decimal = 0
    dot_decimal = 0
    for values in rows[:80]:
        for index in range(min(width, len(values))):
            value = values[index].strip()
            if not _is_number_like(value):
                continue
            clean = value.replace(" ", "").replace(" ", "")
            if "," in clean and "." in clean:
                if clean.rfind(",") > clean.rfind("."):
                    comma_decimal += 1
                else:
                    dot_decimal += 1
            elif "," in clean:
                tail = clean.rsplit(",", 1)[-1]
                if len(tail) in (1, 2):
                    comma_decimal += 1
                elif re.fullmatch(r"\d{1,3}(,\d{3})+", clean.split(",", 1)[0] + "," + tail):
                    pass
            elif "." in clean:
                tail = clean.rsplit(".", 1)[-1]
                if len(tail) in (1, 2):
                    dot_decimal += 1
    if comma_decimal > dot_decimal:
        return ","
    return "."


def detect_date_format(rows: list[list[str]], header: list[str]) -> tuple[str, str]:
    candidate_counts: dict[tuple[str, str], int] = defaultdict(int)
    likely_indices = [
        index
        for index, name in enumerate(header)
        if any(token in _ascii(name.lower()) for token in ("date", "dato", "dag"))
    ]
    scan_indices = likely_indices or list(range(min(len(header), 6)))
    for values in rows[:80]:
        for index in scan_indices:
            if index >= len(values):
                continue
            value = values[index].strip()
            if not _is_date_like(value) and not re.match(r"^\d{8}$", value):
                continue
            for fmt, label in DATE_FORMATS:
                try:
                    datetime.strptime(value, fmt)
                except ValueError:
                    continue
                candidate_counts[(fmt, label)] += 1
    if not candidate_counts:
        return "%Y-%m-%d", "yyyy-mm-dd"
    best = max(candidate_counts.items(), key=lambda item: item[1])[0]
    return best


def detect_header_row(rows: list[list[str]], max_scan: int = 12) -> int:
    if not rows:
        return 0
    best_index = 0
    best_score = float("-inf")
    for index in range(min(max_scan, len(rows))):
        header = rows[index]
        nonempty = [cell.strip() for cell in header if cell.strip()]
        if len(nonempty) < 2:
            continue
        ascii_cells = [_ascii(cell.lower()) for cell in nonempty]
        unique = len(set(ascii_cells))
        texty = sum(1 for cell in nonempty if re.search(r"[a-zA-ZæøåÆØÅ]", cell))
        datey = sum(1 for cell in nonempty if _is_date_like(cell))
        numbery = sum(1 for cell in nonempty if _is_number_like(cell))
        following = rows[index + 1 : index + 6]
        fill = (
            sum(
                1
                for row in following
                if len([cell for cell in row if cell.strip()]) >= max(2, int(len(nonempty) * 0.5))
            )
            / len(following)
            if following
            else 0
        )
        score = (
            (unique / max(1, len(nonempty))) * 2
            + (texty / max(1, len(nonempty))) * 2
            + fill
            + min(1, len(nonempty) / 6)
            - (datey / max(1, len(nonempty))) * 3
            - (numbery / max(1, len(nonempty))) * 1.5
        )
        if score > best_score:
            best_score = score
            best_index = index
    return best_index


def _ascii(value: str) -> str:
    import unicodedata

    folded = value.lower().replace("ø", "o").replace("æ", "ae").replace("å", "a")
    normalized = unicodedata.normalize("NFKD", folded)
    return normalized.encode("ascii", "ignore").decode().strip().lower()


def unique_headers(raw_headers: list[str]) -> tuple[list[str], list[str]]:
    keys: list[str] = []
    labels: list[str] = []
    seen: Counter[str] = Counter()
    for index, raw in enumerate(raw_headers):
        label = raw.strip() or f"Column {index + 1}"
        base = re.sub(r"\s+", " ", label)
        seen[base] += 1
        key = base if seen[base] == 1 else f"{base} ({seen[base]})"
        labels.append(label)
        keys.append(key)
    return keys, labels


def parse_table(
    data: bytes,
    filename: str,
    *,
    sha256: str,
    encoding_override: str | None = None,
    delimiter_override: str | None = None,
    header_row_override: int | None = None,
    decimal_override: str | None = None,
    date_format_override: str | None = None,
) -> ParsedTable:
    suffix = Path(filename).suffix.lower()
    notes: list[str] = []
    if suffix in (".xlsx", ".xlsm"):
        try:
            workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        except Exception as exc:  # openpyxl raises several exception types
            raise ValueError("The spreadsheet could not be read.") from exc
        sheet_name = None
        best_rows: list[list[str]] = []
        for worksheet in workbook.worksheets:
            values = [
                ["" if cell is None else str(cell) for cell in row]
                for row in worksheet.iter_rows(values_only=True)
            ]
            if len(values) > len(best_rows):
                best_rows = values
                sheet_name = worksheet.title
            if len(values) > MAX_ROWS * 2:
                break
        if not best_rows:
            raise ValueError("The spreadsheet has no data.")
        rows = best_rows[:MAX_ROWS]
        width = max((len(row) for row in rows), default=0)
        for row in rows:
            row.extend([""] * (width - len(row)))
        encoding = "XLSX"
        delimiter = None
        fmt = "XLSX"
    elif suffix in (".csv", ".txt"):
        if encoding_override:
            try:
                text = data.decode(encoding_override.lower().replace("windows-1252", "cp1252"))
                encoding = encoding_override
            except (LookupError, UnicodeDecodeError) as exc:
                raise ValueError("The selected encoding could not decode this file.") from exc
        else:
            text, encoding = decode_bytes(data)
        delimiter = delimiter_override or detect_delimiter(text)
        reader = csv.reader(io.StringIO(text), delimiter=delimiter)
        try:
            rows = [row for _, row in zip(range(MAX_ROWS), reader, strict=False)]
        except csv.Error as exc:
            raise ValueError(f"The CSV could not be parsed: {exc}") from exc
        if not rows:
            raise ValueError("The file is empty.")
        width = max((len(row) for row in rows), default=0)
        if width > MAX_COLUMNS:
            raise ValueError(f"Too many columns ({width}); the limit is {MAX_COLUMNS}.")
        for row in rows:
            row.extend([""] * (width - len(row)))
        sheet_name = None
        fmt = "CSV"
    else:
        raise ValueError("Unsupported file type. Upload a CSV, TXT or XLSX file.")

    if not rows:
        raise ValueError("The file is empty.")
    header_row = (
        max(0, min(header_row_override, len(rows) - 1))
        if header_row_override is not None
        else detect_header_row(rows)
    )
    raw_headers = rows[header_row]
    keys, labels = unique_headers(raw_headers)
    data_rows = rows[header_row + 1 :]
    width = len(keys)
    decimal_separator = decimal_override or detect_decimal_separator(data_rows, width)
    if decimal_override:
        notes.append("Decimal separator was set manually.")
    date_format, date_label = detect_date_format(data_rows, raw_headers)
    if date_format_override:
        date_format = date_format_override
        date_label = next(
            (label for fmt, label in DATE_FORMATS if fmt == date_format_override),
            date_format_override,
        )
        notes.append("Date format was set manually.")
    if header_row > 0:
        notes.append(f"Header detected on row {header_row + 1}.")
    columns: list[dict[str, Any]] = []
    for index, key in enumerate(keys):
        samples = [
            row[index].strip()
            for row in data_rows
            if index < len(row) and row[index].strip() and row[index].strip() not in ("-", "—")
        ][:4]
        columns.append(
            {
                "key": key,
                "label": labels[index],
                "index": index,
                "samples": samples,
            }
        )
    detection = Detection(
        format=fmt,
        encoding=encoding,
        delimiter=delimiter,
        header_row=header_row,
        decimal_separator=decimal_separator,
        date_format=date_format,
        date_format_label=date_label,
        sheet=sheet_name,
        confidence_notes=tuple(notes),
    )
    return ParsedTable(
        filename=filename,
        sha256=sha256,
        detection=detection,
        columns=columns,
        rows=data_rows,
    )


def parse_amount(value: str, decimal_separator: str = ".") -> Decimal | None:
    """Parse a displayed amount without ever evaluating it or using floats."""
    if value is None:
        return None
    text = str(value).strip()
    if not text or text in ("-", "—"):
        return None
    negative = False
    if text.startswith("(") and text.endswith(")"):
        negative = True
        text = text[1:-1]
    text = text.replace(" ", "").replace(" ", "").replace(" ", "")
    text = re.sub(r"[^\d.,'+\-()]", "", text)
    if text.endswith("-"):
        negative = True
        text = text[:-1]
    text = text.replace("'", "")
    if text.startswith("-"):
        negative = True
    text = text.lstrip("+-")
    if not text:
        return None
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        if decimal_separator == ",":
            if text.count(",") > 1:
                head, tail = text.rsplit(",", 1)
                text = head.replace(",", "") + "." + tail
            else:
                text = text.replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "." in text:
        if decimal_separator == ".":
            if text.count(".") > 1:
                head, tail = text.rsplit(".", 1)
                text = head.replace(".", "") + "." + tail
        else:
            text = text.replace(".", "")
    try:
        amount = Decimal(text)
    except InvalidOperation:
        return None
    return -amount if negative else amount


def parse_date(value: str, date_format: str) -> tuple[date | None, str | None]:
    text = value.strip()
    if not text:
        return None, "Missing date"
    for fmt in (date_format, "%Y-%m-%d", "%d.%m.%Y", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(text, fmt).date(), None
        except ValueError:
            continue
    try:
        from dateutil import parser as date_parser

        parsed = date_parser.parse(text, dayfirst=True, fuzzy=False)
        return parsed.date(), "Date interpreted with a fallback parser; confirm it is correct."
    except (ValueError, OverflowError):
        return None, f"Could not parse date {text!r}"
