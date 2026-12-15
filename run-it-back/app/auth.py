"""Who is signed in.

Sign-in gives two tokens:

- an access token (short-lived) that proves who you are on each request, and
- a refresh token that gets a new access token when the old one expires.

Both live in HTTP-only cookies, so page scripts can't read them. The refresh
cookie lasts 60 days, which makes a returning runner's QR scan a single tap.
The backend (Supabase or the mock) decides whether a token is valid.
"""

from dataclasses import dataclass
from typing import Annotated
from urllib.parse import quote

from fastapi import Depends, HTTPException, Request, Response

from app.backends import AuthError, Session, get_backend
from app.config import get_settings

ACCESS_COOKIE = "rib_access"
REFRESH_COOKIE = "rib_refresh"
REFRESH_MAX_AGE = 60 * 24 * 60 * 60  # 60 days, in seconds


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str | None
    access_token: str


def set_session_cookies(response: Response, session: Session) -> None:
    secure = get_settings().secure_cookies
    response.set_cookie(
        ACCESS_COOKIE,
        session.access_token,
        max_age=session.expires_in,
        httponly=True,
        secure=secure,
        samesite="lax",
    )
    response.set_cookie(
        REFRESH_COOKIE,
        session.refresh_token,
        max_age=REFRESH_MAX_AGE,
        httponly=True,
        secure=secure,
        samesite="lax",
    )


def clear_session_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE)
    response.delete_cookie(REFRESH_COOKIE)


def optional_user(request: Request) -> CurrentUser | None:
    """The signed-in person, or None. Quietly refreshes an expired access token.

    New cookies from a refresh are written by apply_refreshed_cookies(), which
    runs as middleware, because pages return their own Response objects.
    """
    backend = get_backend()
    token = request.cookies.get(ACCESS_COOKIE)
    if token and (claims := backend.verify_access_token(token)):
        request.state.user = CurrentUser(claims.user_id, claims.email, token)
        return request.state.user

    refresh_token = request.cookies.get(REFRESH_COOKIE)
    if not refresh_token:
        return None
    try:
        session = backend.refresh(refresh_token)
    except AuthError:
        request.state.clear_session = True
        return None

    request.state.refreshed_session = session
    request.state.user = CurrentUser(session.user_id, session.email, session.access_token)
    return request.state.user


def apply_refreshed_cookies(request: Request, response: Response) -> None:
    session = getattr(request.state, "refreshed_session", None)
    if session is not None:
        set_session_cookies(response, session)
    elif getattr(request.state, "clear_session", False):
        clear_session_cookies(response)


OptionalUser = Annotated[CurrentUser | None, Depends(optional_user)]


class SignInRequired(HTTPException):
    def __init__(self, next_path: str):
        super().__init__(status_code=303, headers={"Location": f"/signin?next={quote(next_path)}"})


def require_user(request: Request, user: OptionalUser) -> CurrentUser:
    """Use on pages that need sign-in. Sends signed-out visitors to /signin and back."""
    if user is None:
        next_path = request.url.path
        if request.url.query:
            next_path += f"?{request.url.query}"
        raise SignInRequired(next_path)
    return user


SignedInUser = Annotated[CurrentUser, Depends(require_user)]


class ProfileRequired(HTTPException):
    def __init__(self, next_path: str):
        super().__init__(
            status_code=303, headers={"Location": f"/profile/new?next={quote(next_path)}"}
        )


def require_profile(request: Request, user: SignedInUser) -> CurrentUser:
    """Use on pages that need a profile, such as check-in. Sends people without
    one to the profile form, then back here."""
    request.state.profile = get_backend().get_own_profile(user.access_token, user.id)
    if request.state.profile is None:
        next_path = request.url.path
        if request.url.query:
            next_path += f"?{request.url.query}"
        raise ProfileRequired(next_path)
    return user


UserWithProfile = Annotated[CurrentUser, Depends(require_profile)]


def safe_next(next_path: str | None, default: str = "/") -> str:
    """Only allow redirects to paths on this site, never to another domain."""
    if next_path and next_path.startswith("/") and not next_path.startswith("//"):
        return next_path
    return default
