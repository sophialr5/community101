"""Sign-in pages: a 6-digit code by email, or Google.

The email option is a code typed on the same page, not a magic link, so nobody
has to leave for their mail app while standing at the finish line.
"""

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from supabase_auth import SyncMemoryStorage

from app import supabase_client
from app.auth import (
    clear_session_cookies,
    safe_next,
    set_session_cookies,
)
from app.config import get_settings
from app.templating import templates

router = APIRouter()

VERIFIER_COOKIE = "rib_pkce"


def _signin_page(request: Request, next_path: str, **context):
    return templates.TemplateResponse(request, "signin.html", {"next": next_path, **context})


@router.get("/signin", response_class=HTMLResponse)
def signin(request: Request, next: str = "/"):
    return _signin_page(request, safe_next(next))


@router.post("/signin/email", response_class=HTMLResponse)
def send_email_code(
    request: Request,
    email: Annotated[str, Form()],
    next: Annotated[str, Form()] = "/",
):
    next_path = safe_next(next)
    email = email.strip().lower()
    try:
        supabase_client.auth_client().auth.sign_in_with_otp(
            {"email": email, "options": {"should_create_user": True}}
        )
    except Exception:
        return _signin_page(
            request,
            next_path,
            email=email,
            error="We couldn't send a code to that email. Check it and try again.",
        )
    return templates.TemplateResponse(
        request, "signin_code.html", {"email": email, "next": next_path}
    )


@router.post("/signin/verify")
def verify_email_code(
    request: Request,
    email: Annotated[str, Form()],
    code: Annotated[str, Form()],
    next: Annotated[str, Form()] = "/",
):
    next_path = safe_next(next)
    try:
        result = supabase_client.auth_client().auth.verify_otp(
            {"email": email, "token": code.strip(), "type": "email"}
        )
    except Exception:
        result = None
    if not result or not result.session:
        return templates.TemplateResponse(
            request,
            "signin_code.html",
            {
                "email": email,
                "next": next_path,
                "error": "That code didn't work. Check it, or send a new one.",
            },
            status_code=400,
        )
    return _signed_in(result.session, next_path)


@router.get("/signin/google")
def google_signin(next: str = "/"):
    next_path = safe_next(next)
    storage = SyncMemoryStorage()
    client = supabase_client.auth_client(storage)
    callback = f"{get_settings().app_base_url}/auth/callback?next={quote(next_path)}"
    oauth = client.auth.sign_in_with_oauth(
        {"provider": "google", "options": {"redirect_to": callback}}
    )
    # PKCE: keep the one-time verifier in a short-lived cookie so the callback,
    # a separate request, can prove it started this sign-in.
    verifier = storage.get_item(f"{client.auth._storage_key}-code-verifier")
    response = RedirectResponse(oauth.url, status_code=303)
    response.set_cookie(
        VERIFIER_COOKIE,
        verifier or "",
        max_age=600,
        httponly=True,
        secure=get_settings().secure_cookies,
        samesite="lax",
    )
    return response


@router.get("/auth/callback")
def auth_callback(request: Request, code: str = "", next: str = "/"):
    next_path = safe_next(next)
    verifier = request.cookies.get(VERIFIER_COOKIE)
    if not code or not verifier:
        return RedirectResponse(f"/signin?next={quote(next_path)}", status_code=303)
    try:
        result = supabase_client.auth_client().auth.exchange_code_for_session(
            {"auth_code": code, "code_verifier": verifier}
        )
    except Exception:
        result = None
    if not result or not result.session:
        return RedirectResponse(f"/signin?next={quote(next_path)}", status_code=303)
    response = _signed_in(result.session, next_path)
    response.delete_cookie(VERIFIER_COOKIE)
    return response


@router.post("/signout")
def signout():
    response = RedirectResponse("/", status_code=303)
    clear_session_cookies(response)
    return response


def _signed_in(session, next_path: str) -> RedirectResponse:
    """After sign-in, new people make a profile first, then carry on to next."""
    has_profile = (
        supabase_client.user_client(session.access_token)
        .table("profiles")
        .select("id")
        .eq("id", session.user.id)
        .execute()
        .data
    )
    target = next_path if has_profile else f"/profile/new?next={quote(next_path)}"
    response = RedirectResponse(target, status_code=303)
    set_session_cookies(response, session)
    return response
