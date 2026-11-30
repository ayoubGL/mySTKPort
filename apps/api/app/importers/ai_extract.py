"""AI help for imports: read broker PDFs into rows, and map unfamiliar CSV/XLSX columns.

Uses the same model slot as the advisor note: an OpenRouter key (sk-or-...) in
ANTHROPIC_API_KEY goes through OpenRouter with OPENROUTER_MODEL, otherwise Claude.
The AI only proposes data; every row still goes through the normal preview, validation
and resolve steps before anything is committed.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import re
from typing import Any

from app.config import get_settings
from app.importers.holdings import field_table
from app.importers.mapping import FIELDS
from app.importers.table import ParsedTable

logger = logging.getLogger(__name__)

AI_MODEL = "claude-opus-5-5"
MAX_PDF_TEXT_CHARS = 300_000

TYPE_VALUES = (
    "Buy",
    "Sell",
    "Dividend",
    "Deposit",
    "Withdrawal",
    "Fee",
    "Currency exchange",
    "Split",
)

FIELD_KEYS = [field.key for field in FIELDS]


class AIImportError(Exception):
    """A user-facing reason the AI could not help with this file."""


def ai_available() -> bool:
    settings = get_settings()
    return settings.openrouter_configured or settings.llm_configured


# --------------------------------------------------------------------------- LLM calls


def _strip_to_json(text: str) -> Any:
    text = text.strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fenced:
        text = fenced.group(1).strip()
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise AIImportError("The AI did not return readable data.")
    try:
        return json.loads(text[start : end + 1])
    except ValueError as exc:
        raise AIImportError("The AI did not return readable data.") from exc


def _ask_openrouter(system: str, content: list[dict[str, Any]], max_tokens: int) -> Any:
    import httpx

    settings = get_settings()
    try:
        response = httpx.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {settings.anthropic_api_key.strip()}",
                "X-Title": "Dividend Compass",
            },
            json={
                "model": settings.openrouter_model,
                "max_tokens": max_tokens,
                "reasoning": {"effort": "low", "exclude": True},
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": content},
                ],
            },
            timeout=240.0,
        )
    except httpx.HTTPError as exc:
        raise AIImportError("Could not reach OpenRouter.") from exc
    if response.status_code == 401:
        raise AIImportError("The OpenRouter API key on the server was rejected.")
    if response.status_code == 402:
        raise AIImportError("Your OpenRouter account is out of credits.")
    if response.status_code == 429:
        raise AIImportError("Too many AI requests right now. Try again in a minute.")
    if response.status_code >= 400:
        logger.warning("OpenRouter import call failed", extra={"status": response.status_code})
        raise AIImportError("The AI could not read this file right now.")
    try:
        choice = response.json()["choices"][0]
        text = choice["message"].get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIImportError("OpenRouter returned an unexpected answer.") from exc
    if choice.get("finish_reason") == "length":
        raise AIImportError("The file has too many rows for one AI pass. Split it and retry.")
    return _strip_to_json(text)


def _ask_anthropic(
    system: str, content: list[dict[str, Any]], schema: dict[str, Any], max_tokens: int
) -> Any:
    import anthropic

    settings = get_settings()
    client = anthropic.Anthropic(api_key=settings.anthropic_api_key, timeout=300.0, max_retries=2)
    try:
        with client.beta.messages.stream(
            model=AI_MODEL,
            max_tokens=max_tokens,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=system,
            messages=[{"role": "user", "content": content}],  # type: ignore[typeddict-item]
        ) as stream:
            response = stream.get_final_message()
    except anthropic.AuthenticationError as exc:
        raise AIImportError("The Anthropic API key on the server was rejected.") from exc
    except anthropic.RateLimitError as exc:
        raise AIImportError("Too many AI requests right now. Try again in a minute.") from exc
    except anthropic.APIStatusError as exc:
        logger.warning("Anthropic import call failed", extra={"status": exc.status_code})
        raise AIImportError("The AI could not read this file right now.") from exc
    except anthropic.APIConnectionError as exc:
        raise AIImportError("Could not reach the AI service.") from exc
    if response.stop_reason == "refusal":
        raise AIImportError("The AI declined to read this file.")
    if response.stop_reason == "max_tokens":
        raise AIImportError("The file has too many rows for one AI pass. Split it and retry.")
    text = "".join(b.text for b in response.content if b.type == "text")
    return _strip_to_json(text)


# --------------------------------------------------------------------------- PDF -> rows

_FIELD_GUIDE = "\n".join(f"- {field.key}: {field.label}. {field.help}" for field in FIELDS)

PDF_SYSTEM = f"""You read brokerage statements, contract notes and dividend notices and turn
them into transaction rows for a portfolio app. Extract every transaction the document
shows; do not invent, merge, total or skip any. If the document has no transactions,
return an empty list.

Each transaction has these fields (use null when the document does not state it):
{_FIELD_GUIDE}

Rules:
- trade_date and pay_date as YYYY-MM-DD.
- type is exactly one of: {", ".join(TYPE_VALUES)}.
- Numbers as plain decimals with a dot and no thousands separators or currency
  symbols (1234.56). Quantity, price, total, fee and tax_withheld are positive; the
  type carries the direction.
- currency as a 3-letter ISO code.
- Copy ISINs, tickers and names exactly as printed.
- external_ref: the contract-note / order / transaction number if printed.

Reply with JSON only: {{"transactions": [{{...one object per transaction...}}]}}"""

_ROW_SCHEMA = {
    "type": "object",
    "properties": {key: {"type": ["string", "null"]} for key in FIELD_KEYS},
    "required": FIELD_KEYS,
    "additionalProperties": False,
}
PDF_SCHEMA = {
    "type": "object",
    "properties": {"transactions": {"type": "array", "items": _ROW_SCHEMA}},
    "required": ["transactions"],
    "additionalProperties": False,
}


def pdf_text(data: bytes) -> str:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise AIImportError("This PDF is password-protected. Remove the password first.")
        pages = [page.extract_text() or "" for page in reader.pages]
    except PdfReadError as exc:
        raise AIImportError("The PDF could not be read.") from exc
    return "\n\n".join(f"--- Page {n} ---\n{text}" for n, text in enumerate(pages, 1)).strip()


def _cell(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def parse_pdf_with_ai(data: bytes, filename: str, *, sha256: str) -> ParsedTable:
    """Ask the AI for the PDF's transactions and return them as an already-mapped table."""
    if not ai_available():
        raise AIImportError(
            "Reading PDFs needs the AI. Add an API key (ANTHROPIC_API_KEY) on the server, "
            "or export the statement as CSV/XLSX."
        )
    settings = get_settings()
    instruction: dict[str, Any] = {
        "type": "text",
        "text": f"File: {filename}\nExtract the transactions.",
    }
    if settings.openrouter_configured:
        text = pdf_text(data)
        if len(text.replace("--- Page", "").strip()) < 20:
            raise AIImportError(
                "No text found in this PDF (it may be a scan). Export it as CSV/XLSX instead."
            )
        if len(text) > MAX_PDF_TEXT_CHARS:
            raise AIImportError("This PDF is too long for one AI pass. Split it and retry.")
        content: list[dict[str, Any]] = [
            {"type": "text", "text": f"<document>\n{text}\n</document>"},
            instruction,
        ]
        result = _ask_openrouter(PDF_SYSTEM, content, max_tokens=32000)
    else:
        # Claude reads the PDF directly, including scanned pages.
        content = [
            {
                "type": "document",
                "source": {
                    "type": "base64",
                    "media_type": "application/pdf",
                    "data": base64.standard_b64encode(data).decode("ascii"),
                },
            },
            instruction,
        ]
        result = _ask_anthropic(PDF_SYSTEM, content, PDF_SCHEMA, max_tokens=64000)

    transactions = result.get("transactions") if isinstance(result, dict) else None
    if not isinstance(transactions, list):
        raise AIImportError("The AI did not return readable data.")
    rows = [
        [_cell(item.get(key)) for key in FIELD_KEYS]
        for item in transactions
        if isinstance(item, dict)
    ]
    if not rows:
        raise AIImportError("The AI found no transactions in this PDF.")

    return field_table(
        filename=filename,
        sha256=sha256,
        rows=rows,
        fmt="PDF",
        notes=(
            f"Read by AI ({provider_label()}). Check the rows against the PDF before importing.",
        ),
    )


def identity_mapping(table: ParsedTable) -> dict[str, str]:
    """Column keys of an AI-read PDF table are the field keys; keep only filled columns."""
    return {str(c["key"]): str(c["key"]) for c in table.columns if c.get("samples")}


# --------------------------------------------------------------------------- column mapping

MAPPING_SYSTEM = f"""You map the columns of a broker's transaction export to the fields a
portfolio app needs. Fields:
{_FIELD_GUIDE}

You get each column's key, header and a few sample values (headers may be in Norwegian,
Swedish, Danish or English). Map a field only when a column clearly holds it; use each
column at most once; leave a field null when no column fits. Do not map withholding tax
into fees.

Reply with JSON only: {{"mapping": {{"<field>": "<column key or null>", ...}}}}"""

MAPPING_SCHEMA = {
    "type": "object",
    "properties": {
        "mapping": {
            "type": "object",
            "properties": {key: {"type": ["string", "null"]} for key in FIELD_KEYS},
            "required": FIELD_KEYS,
            "additionalProperties": False,
        }
    },
    "required": ["mapping"],
    "additionalProperties": False,
}


def suggest_mapping(columns: list[dict[str, Any]], current: dict[str, str]) -> dict[str, str]:
    """Fill the fields the alias matcher missed. Existing matches are kept as they are."""
    described = [
        {"key": c["key"], "header": c["label"], "samples": list(c.get("samples", []))[:4]}
        for c in columns
    ]
    content = [{"type": "text", "text": json.dumps({"columns": described}, ensure_ascii=False)}]
    settings = get_settings()
    if settings.openrouter_configured:
        result = _ask_openrouter(MAPPING_SYSTEM, content, max_tokens=4000)
    else:
        result = _ask_anthropic(MAPPING_SYSTEM, content, MAPPING_SCHEMA, max_tokens=8000)
    proposed = result.get("mapping") if isinstance(result, dict) else None
    if not isinstance(proposed, dict):
        raise AIImportError("The AI did not return a mapping.")

    valid_columns = {str(c["key"]) for c in columns}
    merged = dict(current)
    used = set(merged.values())
    for field_key in FIELD_KEYS:
        if field_key in merged:
            continue
        column = proposed.get(field_key)
        if isinstance(column, str) and column in valid_columns and column not in used:
            merged[field_key] = column
            used.add(column)
    return merged


def provider_label() -> str:
    settings = get_settings()
    if settings.openrouter_configured:
        return f"OpenRouter · {settings.openrouter_model}"
    return AI_MODEL
