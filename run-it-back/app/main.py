"""Run It Back web app.

Pages are rendered on the server with Jinja2 templates, and HTMX handles the
small interactive bits (connect buttons, live vote counts) without a separate
JavaScript frontend.
"""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app.config import get_settings

BASE_DIR = Path(__file__).resolve().parent

app = FastAPI(title="Run It Back")
app.add_middleware(GZipMiddleware, minimum_size=500)
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")

templates = Jinja2Templates(directory=BASE_DIR / "templates")


@app.middleware("http")
async def no_indexing(request: Request, call_next):
    # The spec says groups and profiles are never searchable, so no page is indexed.
    response = await call_next(request)
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return response


@app.get("/health")
def health() -> dict:
    """Used by the host to check the app is up. Does not touch the database."""
    return {"status": "ok"}


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return templates.TemplateResponse(
        request,
        "home.html",
        {"app_name": get_settings().app_name},
    )
