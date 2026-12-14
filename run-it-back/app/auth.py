"""Who is signed in.

Supabase Auth issues two tokens at sign-in:

- an access token (a short-lived JWT) that proves who you are on each request, and
- a refresh token that gets a new access token when the old one expires.

Both live in HTTP-only cookies, so page scripts can't read them. The refresh
cookie lasts 60 days, which makes a returning runner's QR scan a single tap.

Access tokens are checked here against Supabase's public signing keys, which are
fetched once and cached, so a normal request costs no extra call to Supabase.
"""

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated
from urllib.parse import quote

import jwt
from fastapi import Depends, HTTPException, Request, Response
from supabase_auth.types import Session

from app import supabase_client
from app.config import get_settings

ACCESS_COOKIE = "rib_access"
REFRESH_COOKIE = "rib_refresh"
REFRESH_MAX_AGE = 60 * 24 * 60 * 60  # 60 days, in seconds


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str | None
    access_token: str


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    url = f"{get_settings().supabase_url}/auth/v1/.well-known/jwks.json"
    return jwt.PyJWKClient(url, cache_keys=True, lifespan=3600)


def verify_access_token(token: str) -> dict | None:
    """Return the token's claims if it is valid and unexpired, else None."""
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") == "HS256":
            # Older projects sign with a shared secret we don't hold, so ask Supabase.
            user = supabase_client.auth_client().auth.get_user(token)
            if not user or not user.user:
                return None
            claims = jwt.decode(token, options={"verify_signature": False})
        else:
            key = _jwks_client().get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token, key.key, algorithms=[header["alg"]], audience="authenticated"
            )
    except Exception:
        return None
    return claims if claims.get("sub") else None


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


def _user_from_claims(claims: dict, token: str) -> CurrentUser:
    return CurrentUser(id=claims["sub"], email=claims.get("email"), access_token=token)


def optional_user(request: Request) -> CurrentUser | None:
    """The signed-in person, or None. Quietly refreshes an expired access token.

    New cookies from a refresh are written by apply_refreshed_cookies(), which
    runs as middleware, because pages return their own Response objects.
    """
    token = request.cookies.get(ACCESS_COOKIE)
    if token and (claims := verify_access_token(token)):
        return _user_from_claims(claims, token)

    refresh_token = request.cookies.get(REFRESH_COOKIE)
    if not refresh_token:
        return None
    try:
        result = supabase_client.auth_client().auth.refresh_session(refresh_token)
    except Exception:
        request.state.clear_session = True
        return None
    if not result.session:
        return None

    request.state.refreshed_session = result.session
    claims = verify_access_token(result.session.access_token)
    return _user_from_claims(claims, result.session.access_token) if claims else None


def apply_refreshed_cookies(request: Request, response: Response) -> None:
    session = getattr(request.state, "refreshed_session", None)
    if session is not None:
        set_session_cookies(response, session)
    elif getattr(request.state, "clear_session", False):
        clear_session_cookies(response)


class SignInRequired(HTTPException):
    def __init__(self, next_path: str):
        super().__init__(status_code=303, headers={"Location": f"/signin?next={quote(next_path)}"})


OptionalUser = Annotated[CurrentUser | None, Depends(optional_user)]


def require_user(request: Request, user: OptionalUser) -> CurrentUser:
    """Use on pages that need sign-in. Sends signed-out visitors to /signin and back."""
    if user is None:
        next_path = request.url.path
        if request.url.query:
            next_path += f"?{request.url.query}"
        raise SignInRequired(next_path)
    return user


SignedInUser = Annotated[CurrentUser, Depends(require_user)]


def safe_next(next_path: str | None, default: str = "/") -> str:
    """Only allow redirects to paths on this site, never to another domain."""
    if next_path and next_path.startswith("/") and not next_path.startswith("//"):
        return next_path
    return default
