"""Optional local app-password gate.

The app binds to 127.0.0.1 by default and needs no password there. If APP_PASSWORD is set,
browser clients exchange it once for a derived session token. The password itself is never
returned and is never stored in the database.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.config import get_settings

router = APIRouter(prefix="/auth", tags=["auth"])

TOKEN_MESSAGE = b"dividend-compass-session-v1"
TOKEN_HEADER = "X-App-Password-Token"


def session_token(password: str) -> str:
    return hmac.new(password.encode("utf-8"), TOKEN_MESSAGE, hashlib.sha256).hexdigest()


def password_required() -> bool:
    return bool(get_settings().app_password.strip())


def provided_token(request: Request) -> str:
    token = request.headers.get(TOKEN_HEADER, "").strip()
    if token:
        return token
    authorization = request.headers.get("authorization", "")
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return ""


def token_is_valid(request: Request) -> bool:
    settings = get_settings()
    if not settings.app_password.strip():
        return True
    token = provided_token(request)
    if not token:
        return False
    return secrets.compare_digest(token, session_token(settings.app_password))


class AuthStatusOut(BaseModel):
    required: bool
    unlocked: bool
    message: str


class LoginRequest(BaseModel):
    password: str = Field(min_length=1, max_length=512)


class LoginOut(BaseModel):
    required: bool
    token: str | None
    message: str


@router.get("/status", response_model=AuthStatusOut)
def status(request: Request) -> AuthStatusOut:
    required = password_required()
    unlocked = token_is_valid(request)
    return AuthStatusOut(
        required=required,
        unlocked=unlocked,
        message=(
            "A local app password is required."
            if required and not unlocked
            else "This local workspace is unlocked."
        ),
    )


@router.post("/login", response_model=LoginOut)
def login(payload: LoginRequest) -> LoginOut:
    settings = get_settings()
    if not settings.app_password.strip():
        return LoginOut(required=False, token=None, message="No app password is configured.")
    if not secrets.compare_digest(payload.password, settings.app_password):
        raise HTTPException(
            status_code=401,
            detail="Incorrect local app password.",
            headers={"WWW-Authenticate": "AppPassword"},
        )
    return LoginOut(
        required=True,
        token=session_token(settings.app_password),
        message="Unlocked. The token is derived from the local password; change the password "
        "to invalidate it.",
    )
