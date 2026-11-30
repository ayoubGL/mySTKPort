"""LLM provider boundary.

The rest of the app never imports the Anthropic SDK directly. That keeps the tool loop,
grounding guard and tests independent of the network, and makes the optional API key a
genuine boundary rather than a de-facto requirement.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from app.config import Settings

logger = logging.getLogger(__name__)

StopReason = Literal["end_turn", "tool_use", "max_tokens", "stop_sequence", "refusal", "other"]


@dataclass(frozen=True)
class ModelToolCall:
    id: str
    name: str
    input: dict[str, Any]


@dataclass(frozen=True)
class LLMTextDelta:
    text: str


@dataclass
class LLMTurn:
    """One completed assistant turn, including any tool-use blocks."""

    content: list[dict[str, Any]]
    text: str
    tool_calls: list[ModelToolCall]
    stop_reason: StopReason
    usage: dict[str, int] = field(default_factory=dict)


class LLMProvider(ABC):
    """Streaming provider contract. One call to ``stream_turn`` is one model turn."""

    name: str = "unknown"
    model: str = "unknown"

    @abstractmethod
    def stream_turn(
        self,
        *,
        system: Sequence[dict[str, Any]] | str,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        max_tokens: int = 4096,
    ) -> AsyncIterator[LLMTextDelta | LLMTurn]:
        raise NotImplementedError


def _normalise_stop_reason(value: str | None) -> StopReason:
    if value in {"end_turn", "tool_use", "max_tokens", "stop_sequence", "refusal"}:
        return value  # type: ignore[return-value]
    return "other"


def _usage_dict(usage: Any) -> dict[str, int]:
    keys = (
        "input_tokens",
        "output_tokens",
        "cache_creation_input_tokens",
        "cache_read_input_tokens",
    )
    result: dict[str, int] = {}
    for key in keys:
        value = getattr(usage, key, None)
        if isinstance(value, int):
            result[key] = value
    return result


class AnthropicLLMProvider(LLMProvider):
    """Official Anthropic SDK, async streaming, manual tool loop support."""

    name = "anthropic"

    def __init__(self, api_key: str, model: str) -> None:
        from anthropic import AsyncAnthropic

        if not api_key:
            raise ValueError("Anthropic API key is required for the live provider")
        self.model = model
        self._client = AsyncAnthropic(api_key=api_key, timeout=120.0, max_retries=2)

    async def _stream(
        self,
        *,
        system: Sequence[dict[str, Any]] | str,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        max_tokens: int,
    ) -> AsyncIterator[LLMTextDelta | LLMTurn]:
        # A local-first app should tolerate a missing *tools* list (e.g. a direct greeting).
        request: dict[str, Any] = {
            "model": self.model,
            "max_tokens": max_tokens,
            "system": system,
            "messages": list(messages),
        }
        if tools:
            request["tools"] = list(tools)
        async with self._client.messages.stream(**request) as stream:
            async for event in stream:
                if (
                    event.type == "content_block_delta"
                    and event.delta.type == "text_delta"
                    and event.delta.text
                ):
                    yield LLMTextDelta(text=event.delta.text)
            final = await stream.get_final_message()

        content = [block.model_dump(mode="json") for block in final.content]
        text = "".join(
            str(block.get("text", "")) for block in content if block.get("type") == "text"
        )
        tool_calls = [
            ModelToolCall(
                id=str(block["id"]),
                name=str(block["name"]),
                input=dict(block.get("input") or {}),
            )
            for block in content
            if block.get("type") == "tool_use"
        ]
        yield LLMTurn(
            content=content,
            text=text,
            tool_calls=tool_calls,
            stop_reason=_normalise_stop_reason(getattr(final, "stop_reason", None)),
            usage=_usage_dict(getattr(final, "usage", None)),
        )

    def stream_turn(
        self,
        *,
        system: Sequence[dict[str, Any]] | str,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        max_tokens: int = 4096,
    ) -> AsyncIterator[LLMTextDelta | LLMTurn]:
        return self._stream(system=system, messages=messages, tools=tools, max_tokens=max_tokens)


def build_llm_provider(settings: Settings) -> LLMProvider | None:
    """Return the live provider, the labelled demo coach, or ``None``.

    The demo coach is not a language model and must always be shown as such in the UI.
    It is only chosen when demo mode is on, no API key exists and the feature is enabled.
    """

    if settings.llm_configured:
        try:
            return AnthropicLLMProvider(settings.anthropic_api_key, settings.llm_model)
        except Exception:
            logger.exception("Could not initialise the Anthropic provider")
            return None

    if settings.demo_mode and settings.demo_assistant:
        from app.ai.demo_provider import DemoCoachProvider

        return DemoCoachProvider()

    return None
