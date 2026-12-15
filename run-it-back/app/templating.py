from pathlib import Path

from fastapi.templating import Jinja2Templates

from app.backends import get_backend
from app.config import get_settings

templates = Jinja2Templates(directory=Path(__file__).resolve().parent / "templates")
templates.env.globals["app_name"] = get_settings().app_name
templates.env.globals["demo_mode"] = lambda: get_backend().is_demo
templates.env.globals["google_sign_in"] = lambda: get_backend().supports_google


def nav_profile(request):
    """The signed-in person's profile for the top bar, or None when signed out.
    Pages that already loaded it (require_profile) don't load it twice."""
    user = getattr(request.state, "user", None)
    if user is None:
        return None
    if not hasattr(request.state, "profile"):
        request.state.profile = get_backend().get_own_profile(user.access_token, user.id)
    return request.state.profile


TABS = (
    ("Groups", "/groups", ("/groups", "/g/", "/events/", "/e/")),
    ("Chats", "/connections", ("/connections", "/chat/")),
    ("Plans", "/plans", ("/plans", "/p/")),
)


def nav_tabs(request):
    path = request.url.path
    return [(label, href, path.startswith(prefixes)) for label, href, prefixes in TABS]


templates.env.globals["nav_profile"] = nav_profile
templates.env.globals["nav_tabs"] = nav_tabs


def local_time(value, fmt="%a %b %-d, %-I:%M %p"):
    """Show a stored UTC time in the club's time zone, like "Sun Dec 14, 8:00 AM"."""
    from zoneinfo import ZoneInfo

    return value.astimezone(ZoneInfo(get_settings().app_timezone)).strftime(fmt)


templates.env.filters["local_time"] = local_time
