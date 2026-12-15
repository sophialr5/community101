"""Sign-in pages: a 6-digit code by email, or Google.

The email option is a code typed on the same page, not a magic link, so nobody
has to leave for their mail app while standing at the finish line. In demo mode
(the mock backend) the code is shown on the page instead of emailed.
"""

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.auth import clear_session_cookies, safe_next, set_session_cookies
from app.backends import AuthError, Session, get_backend
from app.config import get_settings
from app.templating import templates

router = APIRouter()

VERIFIER_COOKIE = "rib_pkce"


def _signin_page(request: Request, next_path: str, status_code: int = 200, **context):
    return templates.TemplateResponse(
        request, "signin.html", {"next": next_path, **context}, status_code=status_code
    )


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
        demo_code = get_backend().send_email_code(email)
    except AuthError:
        return _signin_page(
            request,
            next_path,
            400,
            email=email,
            error="We couldn't send a code to that email. Check it and try again.",
        )
    return templates.TemplateResponse(
        request,
        "signin_code.html",
        {"email": email, "next": next_path, "demo_code": demo_code},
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
        session = get_backend().verify_email_code(email, code.strip())
    except AuthError:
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
    return _signed_in(session, next_path)


@router.get("/signin/google")
def google_signin(request: Request, next: str = "/"):
    next_path = safe_next(next)
    callback = f"{get_settings().app_base_url}/auth/callback?next={quote(next_path)}"
    try:
        url, verifier = get_backend().start_google_sign_in(callback)
    except AuthError:
        return _signin_page(
            request,
            next_path,
            400,
            error="Google sign-in isn't set up yet. Use an email code instead.",
        )
    response = RedirectResponse(url, status_code=303)
    response.set_cookie(
        VERIFIER_COOKIE,
        verifier,
        max_age=600,
        httponly=True,
        secure=get_settings().secure_cookies,
        samesite="lax",
    )
    return response


@router.get("/auth/callback")
def auth_callback(request: Request, code: str = "", next: str = "/"):
    next_path = safe_next(next)
    back_to_signin = RedirectResponse(f"/signin?next={quote(next_path)}", status_code=303)
    verifier = request.cookies.get(VERIFIER_COOKIE)
    if not code or not verifier:
        return back_to_signin
    try:
        session = get_backend().finish_google_sign_in(code, verifier)
    except AuthError:
        return back_to_signin
    response = _signed_in(session, next_path)
    response.delete_cookie(VERIFIER_COOKIE)
    return response


@router.post("/signout")
def signout():
    response = RedirectResponse("/", status_code=303)
    clear_session_cookies(response)
    return response


def _signed_in(session: Session, next_path: str) -> RedirectResponse:
    """After sign-in, new people make a profile first, then carry on to next."""
    profile = get_backend().get_own_profile(session.access_token, session.user_id)
    target = next_path if profile else f"/profile/new?next={quote(next_path)}"
    response = RedirectResponse(target, status_code=303)
    set_session_cookies(response, session)
    return response
