"""Creating a profile. At the run, only a first name and the 18+ box are asked
for; bio line, interests, Instagram and photo can come later from settings."""

from typing import Annotated

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app import supabase_client
from app.auth import SignedInUser, safe_next
from app.templating import templates

router = APIRouter()


def _form(request: Request, next_path: str, status_code: int = 200, **context):
    return templates.TemplateResponse(
        request, "profile_new.html", {"next": next_path, **context}, status_code=status_code
    )


@router.get("/profile/new", response_class=HTMLResponse)
def new_profile(
    request: Request,
    user: SignedInUser,
    next: str = "/",
):
    return _form(request, safe_next(next))


@router.post("/profile/new")
def create_profile(
    request: Request,
    user: SignedInUser,
    first_name: Annotated[str, Form()],
    next: Annotated[str, Form()] = "/",
    is_18_plus: Annotated[bool, Form()] = False,
):
    next_path = safe_next(next)
    first_name = first_name.strip()

    errors = []
    if not 1 <= len(first_name) <= 50:
        errors.append("Add your first name (up to 50 characters).")
    if not is_18_plus:
        errors.append("Run It Back is for people 18 and over.")
    if errors:
        return _form(request, next_path, 400, first_name=first_name, errors=errors)

    supabase_client.user_client(user.access_token).table("profiles").upsert(
        {"id": user.id, "first_name": first_name, "is_18_plus": True}
    ).execute()
    return RedirectResponse(next_path, status_code=303)
