from pathlib import Path

from fastapi.templating import Jinja2Templates

from app.backends import get_backend
from app.config import get_settings

templates = Jinja2Templates(directory=Path(__file__).resolve().parent / "templates")
templates.env.globals["app_name"] = get_settings().app_name
templates.env.globals["demo_mode"] = lambda: get_backend().is_demo
templates.env.globals["google_sign_in"] = lambda: get_backend().supports_google
