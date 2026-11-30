"""Grounded streaming assistant orchestration.

Flow: build an inspectable local context -> loop model turns -> execute deterministic tools
-> sanitize every sentence before it leaves the process -> persist the trace and context
snapshot. Only the provider module knows about the Anthropic SDK.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.context import build_context, extractive_summary, latest_summary_id
from app.ai.grounding import GuardReport, NumberGuard
from app.ai.provider import LLMProvider, LLMTextDelta, LLMTurn
from app.ai.tools import TOOLS, execute_tool
from app.db import get_session_factory
from app.models import Conversation, ConversationSummary, Message
from app.services.settings_service import get_user_settings

logger = logging.getLogger(__name__)

MAX_TOOL_ROUNDS = 6
MAX_TOKENS = 4096

TOOL_LABELS = {
    "get_portfolio_summary": "Portfolio summary",
    "get_holding_detail": "Holding detail",
    "get_health_scores": "Health scores",
    "get_monthly_plan": "Monthly plan",
    "get_history": "Portfolio history",
    "get_dividends": "Dividend ledger",
    "run_what_if": "What-if sandbox",
    "get_projection": "Projection scenarios",
    "get_news": "News status",
    "search_notes": "Decision journal",
    "get_settings_and_rules": "Rules & settings",
}

MONTHLY_REVIEW_INSTRUCTION = """
MONTHLY REVIEW MODE — produce the exact structure required by the system prompt:
**What changed**, **What the engine recommends**, **Risks to watch**, and
**Question to reflect on**. Use tools for every current figure. Be brief. Do not forecast.
"""


def sse(event: str, payload: dict[str, Any]) -> str:
    data = json.dumps(payload, ensure_ascii=False, default=str, separators=(",", ":"))
    return f"event: {event}\ndata: {data}\n\n"


def _json_safe(value: Any) -> Any:
    """Recursively make stored metadata JSON-safe without relying on a global encoder."""

    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if isinstance(value, Mapping):
        return {str(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    dump = getattr(value, "model_dump", None)
    if callable(dump):
        return _json_safe(dump(mode="json"))
    return str(value)


def _usage_total(turns: list[dict[str, Any]]) -> dict[str, int]:
    totals: dict[str, int] = {}
    for usage in turns:
        for key, value in usage.items():
            totals[key] = totals.get(key, 0) + int(value)
    return totals


def _citations(traces: list[dict[str, Any]]) -> list[dict[str, str]]:
    seen: set[tuple[str, str]] = set()
    result: list[dict[str, str]] = []
    for trace in traces:
        key = (str(trace.get("name")), str(trace.get("as_of")))
        if key in seen:
            continue
        seen.add(key)
        result.append(
            {
                "tool": str(trace.get("name")),
                "label": TOOL_LABELS.get(str(trace.get("name")), str(trace.get("name"))),
                "as_of": str(trace.get("as_of")),
                "source": str(trace.get("source") or ""),
            }
        )
    return result


def _result_preview(result_content: str, limit: int = 12_000) -> str:
    return result_content if len(result_content) <= limit else result_content[:limit] + "…"


def _friendly_error(exc: BaseException) -> str:
    name = type(exc).__name__
    if "RateLimit" in name:
        return "The assistant is rate-limited by the provider. Wait a moment and try again."
    if "Authentication" in name or "PermissionDenied" in name:
        return "The Anthropic credential was rejected. Check ANTHROPIC_API_KEY in your local .env."
    if "Connection" in name or "Timeout" in name or "APIConnection" in name:
        return "The assistant provider could not be reached. Check your connection and retry."
    return "The assistant could not complete this reply. Your question is saved; please try again."


def _save_partial_or_final(
    *,
    conversation_id: int,
    content: str,
    tool_traces: list[dict[str, Any]],
    citations: list[dict[str, str]],
    usage: dict[str, Any],
    context_snapshot: dict[str, Any],
    error: str | None = None,
    interrupted: bool = False,
) -> Message:
    SessionLocal = get_session_factory()
    with SessionLocal() as db:
        conversation = db.get(Conversation, conversation_id)
        if conversation is None:
            raise ValueError("Conversation not found while saving assistant reply")
        snapshot = dict(context_snapshot)
        snapshot["guard"] = snapshot.get("guard") or {}
        if error:
            snapshot["error"] = error
        if interrupted:
            snapshot["interrupted"] = True
        message = Message(
            conversation_id=conversation_id,
            role="assistant",
            content=content,
            tool_calls=_json_safe(tool_traces),
            citations=_json_safe(citations),
            token_usage=_json_safe(usage),
            context_snapshot=_json_safe(snapshot),
        )
        db.add(message)
        conversation.updated_at = datetime.now(UTC)
        db.commit()
        db.refresh(message)
        _maybe_summarize(db, conversation)
        return message


def _maybe_summarize(db: Session, conversation: Conversation) -> None:
    settings = get_user_settings(db)
    threshold = settings.assistant.auto_summarize_after_messages
    last_id = latest_summary_id(db, conversation.id)
    rows = list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation.id, Message.id > last_id)
            .order_by(Message.id.asc())
        ).all()
    )
    if len(rows) < threshold:
        return
    summary = extractive_summary(rows)
    if not summary.strip():
        return
    db.add(
        ConversationSummary(
            conversation_id=conversation.id,
            through_message_id=rows[-1].id,
            summary=summary,
        )
    )
    db.commit()


def _message(question: str) -> str:
    return question.strip()


def _summary_snapshot(built_context_snapshot: dict[str, Any]) -> dict[str, Any]:
    snapshot = dict(built_context_snapshot)
    # Tools are sent on every model turn; this is the exact list. Keep it inspectable.
    snapshot["tool_definitions"] = TOOLS
    return snapshot


def _extract_visible(
    guard: NumberGuard,
    text: str,
    visible: list[str],
    warnings: list[dict[str, str]],
) -> list[str]:
    emitted: list[str] = []
    for sanitized, report in guard.feed(text):
        if sanitized:
            emitted.append(sanitized)
            visible.append(sanitized)
        if report.masked:
            warning = {
                "code": "number_withheld",
                "message": (
                    "A number not returned by a tool or the trusted local context was "
                    "withheld from the reply."
                ),
            }
            if warning not in warnings:
                warnings.append(warning)
    return emitted


async def stream_assistant_reply(
    *,
    conversation_id: int,
    provider: LLMProvider,
    page_context: str | None = None,
    mode: str = "chat",
) -> AsyncIterator[str]:
    """Yield SSE frames. The caller must have created the conversation and user message."""

    SessionLocal = get_session_factory()
    with SessionLocal() as db:
        conversation = db.get(Conversation, conversation_id)
        if conversation is None:
            yield sse("error", {"message": "Conversation not found.", "code": "not_found"})
            return
        built = build_context(db, conversation=conversation, page_context=page_context)
        user_settings = get_user_settings(db)
        include_journal = user_settings.assistant.include_journal_context
        latest_user = next(
            (item["content"] for item in reversed(built.messages) if item["role"] == "user"),
            "",
        )

    system_blocks = list(built.system_blocks)
    context_snapshot = _summary_snapshot(built.context_snapshot)
    if mode == "monthly_review":
        system_blocks.append({"type": "text", "text": MONTHLY_REVIEW_INSTRUCTION})
        context_snapshot["mode_instruction"] = MONTHLY_REVIEW_INSTRUCTION

    guard = NumberGuard()
    guard.add_source(built.dynamic_context)
    guard.add_source(latest_user)
    for fact in built.pinned_facts:
        guard.add_source(f"{fact.get('key')}: {fact.get('value')}")

    messages: list[dict[str, Any]] = [dict(item) for item in built.messages]
    visible: list[str] = []
    tool_traces: list[dict[str, Any]] = []
    usage_turns: list[dict[str, int]] = []
    warnings: list[dict[str, str]] = []
    final_message_id: int | None = None
    error_text: str | None = None
    saved = False

    yield sse(
        "meta",
        {
            "conversation_id": conversation_id,
            "provider": provider.name,
            "model": provider.model,
            "demo_coach": provider.name == "demo-coach",
            "prompt_version": built.prompt_version,
            "page_context": built.page_context,
        },
    )

    try:
        completed = False
        last_turn: LLMTurn | None = None
        for _round in range(MAX_TOOL_ROUNDS):
            turn: LLMTurn | None = None
            streamed_this_turn = ""
            async for event in provider.stream_turn(
                system=system_blocks,
                messages=messages,
                tools=TOOLS,
                max_tokens=MAX_TOKENS,
            ):
                if isinstance(event, LLMTextDelta):
                    streamed_this_turn += event.text
                    for sanitized in _extract_visible(guard, event.text, visible, warnings):
                        yield sse("text_delta", {"text": sanitized})
                else:
                    turn = event

            if turn is None:
                raise RuntimeError("The model stream ended without a final message")

            # Some providers may emit a final message without streamed text; preserve it.
            if not streamed_this_turn and turn.text:
                streamed_this_turn = turn.text
                for sanitized in _extract_visible(guard, turn.text, visible, warnings):
                    yield sse("text_delta", {"text": sanitized})
            elif turn.text and not turn.text.startswith(streamed_this_turn):
                remainder = turn.text[len(streamed_this_turn) :]
                if remainder:
                    for sanitized in _extract_visible(guard, remainder, visible, warnings):
                        yield sse("text_delta", {"text": sanitized})

            trailing, trailing_report = guard.flush()
            if trailing:
                visible.append(trailing)
                yield sse("text_delta", {"text": trailing})
            if trailing_report.masked:
                warning = {
                    "code": "number_withheld",
                    "message": "A number without a trusted source was withheld.",
                }
                if warning not in warnings:
                    warnings.append(warning)

            if turn.usage:
                usage_turns.append(turn.usage)
            last_turn = turn

            if not turn.tool_calls:
                completed = True
                break

            if _round >= MAX_TOOL_ROUNDS - 1:
                warnings.append(
                    {
                        "code": "tool_limit",
                        "message": "The assistant hit its tool-call limit for this reply.",
                    }
                )
                break

            messages.append({"role": "assistant", "content": turn.content})
            tool_results: list[dict[str, Any]] = []
            for call in turn.tool_calls:
                yield sse(
                    "tool_start",
                    {"id": call.id, "name": call.name, "input": call.input},
                )
                payload = call.input if isinstance(call.input, dict) else {}
                try:
                    result = await asyncio.to_thread(
                        _execute_tool_sync,
                        call.name,
                        payload,
                        include_journal,
                    )
                    content = result.content()
                    is_error = not result.ok
                    ok = result.ok
                    summary = result.summary
                    as_of = result.as_of
                    source = result.source
                except Exception as exc:
                    logger.exception("Assistant tool execution failed")
                    content = json.dumps(
                        {"tool": call.name, "ok": False, "error": f"{type(exc).__name__}: {exc}"}
                    )
                    is_error = True
                    ok = False
                    summary = "Tool execution failed."
                    as_of = datetime.now(UTC).isoformat()
                    source = "Dividend Compass tool error"
                guard.add_source(content)
                trace = {
                    "id": call.id,
                    "name": call.name,
                    "input": payload,
                    "ok": ok,
                    "summary": summary,
                    "as_of": as_of,
                    "source": source,
                    "result_preview": _result_preview(content),
                }
                tool_traces.append(trace)
                tool_results.append(
                    {
                        "type": "tool_result",
                        "tool_use_id": call.id,
                        "content": content,
                        "is_error": is_error,
                    }
                )
                yield sse(
                    "tool_result",
                    {
                        "id": call.id,
                        "name": call.name,
                        "ok": ok,
                        "summary": summary,
                        "as_of": as_of,
                        "source": source,
                    },
                )
            messages.append({"role": "user", "content": tool_results})

        if not completed and last_turn is not None and last_turn.tool_calls:
            fallback = (
                "\n\nI stopped after several data lookups without reaching a final answer. "
                "Try a narrower question so I can complete the analysis."
            )
            visible.append(fallback)
            yield sse("text_delta", {"text": fallback})

        cleaned = "".join(visible).strip()
        if not cleaned:
            cleaned = (
                "I could not produce a grounded answer from the available local data. "
                "Try asking about the monthly plan, a holding, dividends or the decision journal."
            )
            visible.append(cleaned)
            yield sse("text_delta", {"text": cleaned})

        guard_report: GuardReport = guard.report
        citations = _citations(tool_traces)
        usage = _usage_total(usage_turns)
        usage_payload = {
            **usage,
            "provider": provider.name,
            "model": provider.model,
            "guard_masked": guard_report.masked,
            "context_chars": built.approx_input_chars,
        }
        context_snapshot["tool_traces"] = tool_traces
        context_snapshot["guard"] = guard_report.as_dict()
        context_snapshot["token_usage"] = usage_payload
        context_snapshot["final_messages"] = _messages_for_inspection(messages)
        message = await asyncio.to_thread(
            _save_partial_or_final,
            conversation_id=conversation_id,
            content=cleaned,
            tool_traces=tool_traces,
            citations=citations,
            usage=usage_payload,
            context_snapshot=context_snapshot,
        )
        saved = True
        final_message_id = message.id
        yield sse(
            "complete",
            {
                "conversation_id": conversation_id,
                "message_id": message.id,
                "content": cleaned,
                "citations": citations,
                "tool_calls": tool_traces,
                "token_usage": usage_payload,
                "guard": guard_report.as_dict(),
                "warnings": warnings,
                "context": context_snapshot,
                "created_at": message.created_at.isoformat(),
            },
        )
    except asyncio.CancelledError:
        if not saved and visible:
            partial = "".join(visible).strip()
            if partial:
                context_snapshot["tool_traces"] = tool_traces
                context_snapshot["guard"] = guard.report.as_dict()
                context_snapshot["token_usage"] = _usage_total(usage_turns)
                try:
                    await asyncio.to_thread(
                        _save_partial_or_final,
                        conversation_id=conversation_id,
                        content=partial,
                        tool_traces=tool_traces,
                        citations=_citations(tool_traces),
                        usage=_usage_total(usage_turns),
                        context_snapshot=context_snapshot,
                        interrupted=True,
                    )
                except Exception:
                    logger.exception("Could not save interrupted assistant reply")
        raise
    except Exception as exc:
        logger.exception("Assistant stream failed")
        error_text = _friendly_error(exc)
        partial = "".join(visible).strip()
        content = (partial + "\n\n" + error_text).strip() if partial else error_text
        context_snapshot["tool_traces"] = tool_traces
        context_snapshot["guard"] = guard.report.as_dict()
        context_snapshot["token_usage"] = _usage_total(usage_turns)
        try:
            message = await asyncio.to_thread(
                _save_partial_or_final,
                conversation_id=conversation_id,
                content=content,
                tool_traces=tool_traces,
                citations=_citations(tool_traces),
                usage=_usage_total(usage_turns),
                context_snapshot=context_snapshot,
                error=error_text,
            )
            final_message_id = message.id
            saved = True
        except Exception:
            logger.exception("Could not persist failed assistant reply")
        yield sse(
            "error",
            {
                "message": error_text,
                "code": "provider_error",
                "conversation_id": conversation_id,
                "message_id": final_message_id,
                "partial": partial,
            },
        )


def _execute_tool_sync(name: str, payload: dict[str, Any], include_journal: bool) -> Any:
    SessionLocal = get_session_factory()
    with SessionLocal() as db:
        return execute_tool(db, name, payload, include_journal_context=include_journal)


def _messages_for_inspection(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Make the final request history JSON-safe without unbounded duplication."""

    result: list[dict[str, Any]] = []
    for message in messages:
        content = message.get("content")
        if isinstance(content, list):
            compact: list[dict[str, Any]] = []
            for block in content:
                if not isinstance(block, dict):
                    compact.append({"type": "text", "text": str(block)})
                    continue
                if block.get("type") == "tool_result":
                    text = str(block.get("content") or "")
                    compact.append(
                        {
                            "type": "tool_result",
                            "tool_use_id": block.get("tool_use_id"),
                            "is_error": block.get("is_error", False),
                            "content": _result_preview(text, 4000),
                        }
                    )
                elif block.get("type") == "text":
                    compact.append({"type": "text", "text": block.get("text", "")})
                elif block.get("type") == "tool_use":
                    compact.append(
                        {
                            "type": "tool_use",
                            "id": block.get("id"),
                            "name": block.get("name"),
                            "input": block.get("input"),
                        }
                    )
                else:
                    compact.append({"type": str(block.get("type")), "note": "thinking omitted"})
            result.append({"role": message.get("role"), "content": compact})
        else:
            result.append({"role": message.get("role"), "content": str(content or "")})
    return result


def conversation_payload(conversation: Conversation, db: Session) -> dict[str, Any]:
    count = db.scalar(
        select(func.count(Message.id)).where(Message.conversation_id == conversation.id)
    )
    last = db.scalar(
        select(Message)
        .where(Message.conversation_id == conversation.id)
        .order_by(Message.id.desc())
        .limit(1)
    )
    return {
        "id": conversation.id,
        "title": conversation.title,
        "page_context": conversation.page_context,
        "archived": conversation.archived,
        "created_at": conversation.created_at,
        "updated_at": conversation.updated_at,
        "message_count": int(count or 0),
        "last_message_preview": (last.content[:160] if last is not None and last.content else None),
        "last_message_at": last.created_at if last is not None else None,
    }


def message_payload(message: Message) -> dict[str, Any]:
    return {
        "id": message.id,
        "conversation_id": message.conversation_id,
        "role": message.role,
        "content": message.content,
        "tool_calls": message.tool_calls or [],
        "citations": message.citations or [],
        "token_usage": message.token_usage,
        "context_snapshot": message.context_snapshot,
        "created_at": message.created_at,
    }


def make_title(text: str) -> str:
    compact = " ".join(text.split())
    if len(compact) <= 72:
        return compact
    return compact[:69].rstrip() + "…"


def page_with_focus(page: str, detail: str | None = None) -> str:
    if detail:
        return f"Page: {page}. Focus: {detail}"
    return f"Page: {page}."
