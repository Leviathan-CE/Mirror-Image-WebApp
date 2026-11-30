from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
#from app.schema import ensure_schema
from app.media_urls import MEDIA_URL_PREFIX
from app.routers import health
from app.routers import card_manager
from app.routers import admin_analytics
from app.routers import admin_cards
from app.routers import admin_decks
from app.routers import admin_users
from app.routers import auth
from app.routers import email_auth
from app.routers import billing
from app.routers import decks
from app.routers import media
from app.routers import assets
from app.routers import play_rooms
from app.routers import site_settings
from app.routers import announcements_public
from app.routers import admin_announcements
from app.routers import notifications
from app.routers import mailing_list
from app.analytics import (
    LOGIN_PATHS,
    host_sampler,
    peek_user_id_from_authorization,
    peek_user_id_from_token,
    record_http_activity,
    should_skip_path,
)
from app.settings import frontend_origins, is_dev
from app.security import assert_production_secret

"""
Application entry point for the Mirror Image API.

This module creates the FastAPI app and registers API routers.

Images are NOT mounted as static files: card art and deck covers are served by
`app.routers.media` behind a signature, because the old open `/thumbnails`
mount exposed unreleased card art to anyone who could derive its path.
"""

def api_doc_urls() -> dict[str, str | None]:
    """Public schema routes. Hidden when APP_ENV is production."""
    if is_dev():
        return {
            "docs_url": "/docs",
            "redoc_url": "/redoc",
            "openapi_url": "/openapi.json",
        }
    return {
        "docs_url": None,
        "redoc_url": None,
        "openapi_url": None,
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Run startup/shutdown hooks for the API lifecycle.

    Schema setup is intentionally disabled for now, but this is where
    startup work should run before the app begins serving requests.
    """
    assert_production_secret()
    import asyncio

    from app.inbox_pubsub import inbox_hub

    #ensure_schema()
    inbox_hub.bind_loop(asyncio.get_running_loop())
    host_sampler.start()
    try:
        from psycopg2 import OperationalError

        from app.db import get_connection
        from app.retention import delete_expired_print_grants

        with get_connection() as conn:
            with conn.cursor() as cur:
                delete_expired_print_grants(cur)
            conn.commit()
    except OperationalError:
        pass
    yield
    host_sampler.stop()


app = FastAPI(
    title="Mirror Image API",
    lifespan=lifespan,
    **api_doc_urls(),
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins(),
    # Dev: any localhost / 127.0.0.1 port (Vite 5173, preview, etc.)
    allow_origin_regex=(
        r"https?://(localhost|127\.0\.0\.1)(:\d+)?" if is_dev() else None
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_MEDIA_PATH_PREFIX = f"/{MEDIA_URL_PREFIX}/"


@app.middleware("http")
async def media_cache_headers(request, call_next):
    """
    Drop conditional headers so FileResponse cannot answer 304.

    Cache-Control is set by ``media.get_media`` (published/preview long-cache
    vs not-published no-store). Middleware only strips validators.
    """
    if request.url.path.startswith(_MEDIA_PATH_PREFIX):
        request.scope["headers"] = [
            (name, value)
            for name, value in request.scope["headers"]
            if name.lower()
            not in (b"if-none-match", b"if-modified-since")
        ]

    response = await call_next(request)

    if request.url.path.startswith(_MEDIA_PATH_PREFIX):
        if "etag" in response.headers:
            del response.headers["etag"]
        if "last-modified" in response.headers:
            del response.headers["last-modified"]
    return response


@app.middleware("http")
async def record_app_activity(request, call_next):
    """Count requests for admin analytics. Does not gate access."""
    response = await call_next(request)
    if request.method == "OPTIONS":
        return response
    path = request.url.path
    if should_skip_path(path):
        return response
    is_login = path in LOGIN_PATHS and request.method == "POST" and response.status_code < 400
    user_id = peek_user_id_from_authorization(
        request.headers.get("authorization")
    )
    if user_id is None:
        from app.security import SESSION_COOKIE_NAME

        user_id = peek_user_id_from_token(
            request.cookies.get(SESSION_COOKIE_NAME)
        )
    try:
        record_http_activity(user_id=user_id, is_login=is_login)
    except Exception:
        pass
    return response


app.include_router(health.router)
app.include_router(site_settings.router)
app.include_router(auth.router)
app.include_router(email_auth.router)
app.include_router(billing.router)
app.include_router(decks.router)
app.include_router(play_rooms.router)
app.include_router(admin_analytics.router)
app.include_router(admin_cards.router)
app.include_router(admin_users.router)
app.include_router(admin_decks.router)
app.include_router(announcements_public.router)
app.include_router(admin_announcements.router)
app.include_router(notifications.router)
app.include_router(mailing_list.router)
app.include_router(card_manager.router)
app.include_router(media.router)
app.include_router(assets.router)

media.MEDIA_DIR.mkdir(parents=True, exist_ok=True)
assets.SYSTEM_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
