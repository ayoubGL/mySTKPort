"""FastAPI application entry point."""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, ORJSONResponse

from app.api.routes import accounts as accounts_routes
from app.api.routes import assistant as assistant_routes
from app.api.routes import auth as auth_routes
from app.api.routes import backups as backup_routes
from app.api.routes import data as data_routes
from app.api.routes import discover as discover_routes
from app.api.routes import history as history_routes
from app.api.routes import imports as import_routes
from app.api.routes import instruments as instrument_routes
from app.api.routes import journal as journal_routes
from app.api.routes import plans as plan_routes
from app.api.routes import portfolio as portfolio_routes
from app.api.routes import projections as projection_routes
from app.api.routes import reports as report_routes
from app.api.routes import sandbox as sandbox_routes
from app.api.routes import settings as settings_routes
from app.api.routes import simple as simple_routes
from app.api.routes import system as system_routes
from app.api.routes import transactions as transaction_routes
from app.api.routes.auth import password_required, token_is_valid
from app.config import get_settings
from app.db import get_session_factory, initialize_database
from app.logging_config import configure_logging
from app.scheduler import start_scheduler, stop_scheduler
from app.services.demo_seed import seed_demo

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(settings)
    initialize_database(settings)
    if settings.demo_mode:
        Session = get_session_factory()
        with Session() as db:
            try:
                result = seed_demo(db, if_empty=True)
                if result.seeded:
                    logger.info("Demo portfolio seeded", extra={"rows": result.transactions})
            except Exception:
                logger.exception("Demo seed failed; the app remains available")
    start_scheduler(settings)
    logger.info(
        "API started",
        extra={"demo_mode": settings.demo_mode, "llm_configured": settings.llm_configured},
    )
    yield
    stop_scheduler()
    logger.info("API stopped")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Dividend Compass API",
        version=settings.app_version,
        description=(
            "Local-first dividend portfolio analysis. Advisory only: no orders, no broker "
            "credentials, no price targets."
        ),
        lifespan=lifespan,
        default_response_class=ORJSONResponse,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "X-App-Password-Token",
            "Authorization",
            "X-Request-ID",
        ],
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next: object):  # type: ignore[no-untyped-def]
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        start = time.perf_counter()
        if (
            password_required()
            and request.method != "OPTIONS"
            and request.url.path.startswith("/api/")
            and not request.url.path.startswith("/api/auth/")
            and request.url.path != "/api/health"
            and not token_is_valid(request)
        ):
            response = JSONResponse(
                status_code=401,
                content={
                    "detail": "A local app password is required.",
                    "code": "password_required",
                },
            )
        else:
            response = await call_next(request)  # type: ignore[operator]
        duration_ms = int((time.perf_counter() - start) * 1000)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path not in ("/api/health",):
            logger.info(
                "request",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": duration_ms,
                },
            )
        return response

    @app.exception_handler(Exception)
    async def unhandled_error(request: Request, exc: Exception) -> ORJSONResponse:
        logger.exception("Unhandled API error", extra={"path": request.url.path})
        return ORJSONResponse(
            status_code=500,
            content={
                "detail": "Something went wrong. Your local data was not changed.",
                "code": "internal_error",
                "request_id": request.headers.get("x-request-id"),
            },
        )

    app.include_router(system_routes.router, prefix="/api")
    app.include_router(settings_routes.router, prefix="/api")
    app.include_router(accounts_routes.router, prefix="/api")
    app.include_router(auth_routes.router, prefix="/api")
    app.include_router(assistant_routes.router, prefix="/api")
    app.include_router(backup_routes.router, prefix="/api")
    app.include_router(history_routes.router, prefix="/api")
    app.include_router(portfolio_routes.router, prefix="/api")
    app.include_router(plan_routes.router, prefix="/api")
    app.include_router(projection_routes.router, prefix="/api")
    app.include_router(import_routes.router, prefix="/api")
    app.include_router(instrument_routes.router, prefix="/api")
    app.include_router(journal_routes.router, prefix="/api")
    app.include_router(transaction_routes.router, prefix="/api")
    app.include_router(report_routes.router, prefix="/api")
    app.include_router(data_routes.router, prefix="/api")
    app.include_router(discover_routes.router, prefix="/api")
    app.include_router(sandbox_routes.router, prefix="/api")
    app.include_router(simple_routes.router, prefix="/api")
    return app


app = create_app()
