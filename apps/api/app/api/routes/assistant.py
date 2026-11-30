"""Assistant conversations, grounded chat streaming, context and monthly reviews."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.assistant_service import (
    conversation_payload,
    make_title,
    message_payload,
    stream_assistant_reply,
)
from app.ai.context import context_preview, load_system_prompt, sanitize_page_context
from app.ai.provider import LLMProvider, build_llm_provider
from app.ai.tools import tool_names_for_display
from app.api.schemas import (
    AssistantChatRequest,
    AssistantConversationDetailOut,
    AssistantConversationOut,
    AssistantConversationUpdate,
    AssistantMonthlyReviewRequest,
    AssistantStatusOut,
)
from app.config import Settings, get_settings
from app.db import get_db
from app.models import Conversation, Message
from app.services.settings_service import get_user_settings

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/assistant", tags=["assistant"])


def get_llm_provider(
    settings: Annotated[Settings, Depends(get_settings)],
) -> LLMProvider:
    provider = build_llm_provider(settings)
    if provider is None:
        raise HTTPException(
            status_code=503,
            detail=(
                "The assistant is not configured. Add ANTHROPIC_API_KEY to your local .env "
                "and restart the API. Demo mode can use the deterministic demo coach without "
                "a key."
            ),
        )
    return provider


@router.get("/status", response_model=AssistantStatusOut)
def status(
    settings: Annotated[Settings, Depends(get_settings)],
    db: Session = Depends(get_db),
) -> AssistantStatusOut:
    provider = build_llm_provider(settings)
    prompt, version, digest = load_system_prompt()
    _ = prompt
    demo = provider is not None and provider.name == "demo-coach"
    if provider is None:
        message = (
            "No assistant provider is configured. Set ANTHROPIC_API_KEY in .env, or enable "
            "DEMO_MODE and DEMO_ASSISTANT for the deterministic demo coach."
        )
    elif demo:
        message = (
            "The deterministic demo coach is active. It is not AI-generated; it templates "
            "answers from real local tools and labels them as demo."
        )
    else:
        message = "The live Anthropic assistant is configured. Context is inspectable per answer."
    return AssistantStatusOut(
        configured=provider is not None,
        provider=provider.name if provider else "none",
        demo_coach=demo,
        model=provider.model if provider else "none",
        prompt_version=f"{version}+{digest}",
        tools=tool_names_for_display(),
        message=message,
    )


@router.get("/conversations", response_model=list[AssistantConversationOut])
def list_conversations(
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[AssistantConversationOut]:
    rows = list(
        db.scalars(
            select(Conversation)
            .where(Conversation.archived.is_(False))
            .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
            .limit(limit)
        ).all()
    )
    return [AssistantConversationOut(**conversation_payload(row, db)) for row in rows]


@router.get("/conversations/{conversation_id}", response_model=AssistantConversationDetailOut)
def get_conversation(
    conversation_id: int, db: Session = Depends(get_db)
) -> AssistantConversationDetailOut:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    messages = list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.id.asc())
        ).all()
    )
    payload = conversation_payload(conversation, db)
    return AssistantConversationDetailOut(
        **payload, messages=[message_payload(message) for message in messages]
    )


@router.patch("/conversations/{conversation_id}", response_model=AssistantConversationOut)
def update_conversation(
    conversation_id: int,
    payload: AssistantConversationUpdate,
    db: Session = Depends(get_db),
) -> AssistantConversationOut:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if payload.title is not None:
        conversation.title = payload.title.strip()
    if payload.archived is not None:
        conversation.archived = payload.archived
    conversation.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(conversation)
    return AssistantConversationOut(**conversation_payload(conversation, db))


@router.delete("/conversations/{conversation_id}")
def delete_conversation(conversation_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.delete(conversation)
    db.commit()
    return {"deleted": 1, "conversation_id": conversation_id}


@router.post("/context-preview")
def preview_context(
    payload: AssistantChatRequest, db: Session = Depends(get_db)
) -> dict[str, object]:
    conversation = None
    if payload.conversation_id is not None:
        conversation = db.get(Conversation, payload.conversation_id)
        if conversation is None:
            raise HTTPException(status_code=404, detail="Conversation not found")
    return context_preview(
        db,
        conversation=conversation,
        message=payload.message,
        page_context=payload.page_context,
    )


@router.post("/chat")
def chat(
    payload: AssistantChatRequest,
    provider: Annotated[LLMProvider, Depends(get_llm_provider)],
    db: Session = Depends(get_db),
) -> StreamingResponse:
    user_settings = get_user_settings(db)
    if not user_settings.assistant.enabled:
        raise HTTPException(status_code=403, detail="The assistant is disabled in settings.")
    conversation = None
    if payload.conversation_id is not None:
        conversation = db.get(Conversation, payload.conversation_id)
        if conversation is None:
            raise HTTPException(status_code=404, detail="Conversation not found")
        if conversation.archived:
            raise HTTPException(status_code=409, detail="This conversation is archived.")
    if conversation is None:
        conversation = Conversation(
            title=make_title(payload.message),
            page_context=sanitize_page_context(payload.page_context) or None,
        )
        db.add(conversation)
        db.flush()
    elif conversation.title in {"", "New conversation"}:
        conversation.title = make_title(payload.message)
    if payload.page_context:
        conversation.page_context = sanitize_page_context(payload.page_context) or None
    conversation.updated_at = datetime.now(UTC)
    db.add(
        Message(
            conversation_id=conversation.id,
            role="user",
            content=payload.message.strip(),
        )
    )
    db.commit()
    conversation_id = conversation.id
    return StreamingResponse(
        stream_assistant_reply(
            conversation_id=conversation_id,
            provider=provider,
            page_context=payload.page_context,
            mode="chat",
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.post("/conversations/{conversation_id}/regenerate")
def regenerate(
    conversation_id: int,
    provider: Annotated[LLMProvider, Depends(get_llm_provider)],
    db: Session = Depends(get_db),
) -> StreamingResponse:
    user_settings = get_user_settings(db)
    if not user_settings.assistant.enabled:
        raise HTTPException(status_code=403, detail="The assistant is disabled in settings.")
    conversation = db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    messages = list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.id.desc())
            .limit(2)
        ).all()
    )
    if not messages:
        raise HTTPException(status_code=409, detail="There is no message to regenerate.")
    latest = messages[0]
    if latest.role == "assistant":
        db.delete(latest)
        db.flush()
        messages = messages[1:]
    if not messages or messages[0].role != "user":
        db.rollback()
        raise HTTPException(status_code=409, detail="The last turn has no user question.")
    conversation.updated_at = datetime.now(UTC)
    db.commit()
    return StreamingResponse(
        stream_assistant_reply(
            conversation_id=conversation_id,
            provider=provider,
            page_context=conversation.page_context,
            mode="chat",
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.post("/monthly-review")
def monthly_review(
    payload: AssistantMonthlyReviewRequest,
    provider: Annotated[LLMProvider, Depends(get_llm_provider)],
    db: Session = Depends(get_db),
) -> StreamingResponse:
    user_settings = get_user_settings(db)
    if not user_settings.assistant.enabled:
        raise HTTPException(status_code=403, detail="The assistant is disabled in settings.")
    now = datetime.now(ZoneInfo("Europe/Oslo"))
    title = f"Monthly review — {now.strftime('%B %Y')}"
    conversation = Conversation(
        title=title,
        page_context=sanitize_page_context(payload.page_context) or "Page: monthly review.",
    )
    db.add(conversation)
    db.flush()
    db.add(
        Message(
            conversation_id=conversation.id,
            role="user",
            content=f"Please generate my monthly review for {now.strftime('%B %Y')}.",
        )
    )
    db.commit()
    conversation_id = conversation.id
    return StreamingResponse(
        stream_assistant_reply(
            conversation_id=conversation_id,
            provider=provider,
            page_context=conversation.page_context,
            mode="monthly_review",
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
