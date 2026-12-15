"""Run It Back web app.

Pages are rendered on the server with Jinja2 templates, and HTMX handles the
small interactive bits (connect buttons, live vote counts) without a separate
JavaScript frontend.
"""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.auth import OptionalUser, apply_refreshed_cookies
from app.routes import auth, chat, checkin, groups, plans, profile, safety
from app.templating import templates

BASE_DIR = Path(__file__).resolve().parent

app = FastAPI(title="Run It Back")
app.add_middleware(GZipMiddleware, minimum_size=500)
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
app.include_router(auth.router)
app.include_router(profile.router)
app.include_router(groups.router)
app.include_router(checkin.router)
app.include_router(chat.router)
app.include_router(safety.router)
app.include_router(plans.router)


@app.middleware("http")
async def response_headers(request: Request, call_next):
    response = await call_next(request)
    # The spec says groups and profiles are never searchable, so no page is indexed.
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    apply_refreshed_cookies(request, response)
    return response


@app.exception_handler(StarletteHTTPException)
async def friendly_not_found(request: Request, exc: StarletteHTTPException):
    if exc.status_code == 404:
        return templates.TemplateResponse(request, "not_found.html", status_code=404)
    return await http_exception_handler(request, exc)


@app.get("/health")
def health() -> dict:
    """Used by the host to check the app is up. Does not touch the database."""
    return {"status": "ok"}


@app.get("/", response_class=HTMLResponse)
def home(request: Request, user: OptionalUser):
    return templates.TemplateResponse(request, "home.html", {"user": user})
