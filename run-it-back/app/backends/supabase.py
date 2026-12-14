"""The real backend: Supabase Auth for sign-in, Postgres for data.

Access tokens are checked against Supabase's public signing keys, which are
fetched once and cached, so a normal request costs no extra call to Supabase.
"""

from functools import lru_cache

import jwt
from supabase_auth import SyncMemoryStorage

from app import supabase_client
from app.backends.base import AuthError, Claims, Profile, Session
from app.config import get_settings


def _session(result) -> Session:
    if not result or not result.session:
        raise AuthError("no session returned")
    s = result.session
    return Session(
        access_token=s.access_token,
        refresh_token=s.refresh_token,
        expires_in=s.expires_in,
        user_id=s.user.id,
        email=s.user.email,
    )


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    url = f"{get_settings().supabase_url}/auth/v1/.well-known/jwks.json"
    return jwt.PyJWKClient(url, cache_keys=True, lifespan=3600)


class SupabaseBackend:
    is_demo = False
    supports_google = True

    # Sign-in

    def send_email_code(self, email: str) -> None:
        try:
            supabase_client.auth_client().auth.sign_in_with_otp(
                {"email": email, "options": {"should_create_user": True}}
            )
        except Exception as error:
            raise AuthError("could not send code") from error
        return None

    def verify_email_code(self, email: str, code: str) -> Session:
        try:
            result = supabase_client.auth_client().auth.verify_otp(
                {"email": email, "token": code, "type": "email"}
            )
        except Exception as error:
            raise AuthError("wrong code") from error
        return _session(result)

    def start_google_sign_in(self, redirect_to: str) -> tuple[str, str]:
        # PKCE: the client makes a one-time verifier. The caller keeps it until
        # the callback, a separate request, to prove it started this sign-in.
        storage = SyncMemoryStorage()
        client = supabase_client.auth_client(storage)
        oauth = client.auth.sign_in_with_oauth(
            {"provider": "google", "options": {"redirect_to": redirect_to}}
        )
        verifier = storage.get_item(f"{client.auth._storage_key}-code-verifier") or ""
        return oauth.url, verifier

    def finish_google_sign_in(self, code: str, verifier: str) -> Session:
        try:
            result = supabase_client.auth_client().auth.exchange_code_for_session(
                {"auth_code": code, "code_verifier": verifier}
            )
        except Exception as error:
            raise AuthError("could not finish Google sign-in") from error
        return _session(result)

    def refresh(self, refresh_token: str) -> Session:
        try:
            result = supabase_client.auth_client().auth.refresh_session(refresh_token)
        except Exception as error:
            raise AuthError("could not refresh") from error
        return _session(result)

    def verify_access_token(self, token: str) -> Claims | None:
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
        if not claims.get("sub"):
            return None
        return Claims(user_id=claims["sub"], email=claims.get("email"))

    # Profiles

    def get_own_profile(self, access_token: str, user_id: str) -> Profile | None:
        rows = (
            supabase_client.user_client(access_token)
            .table("profiles")
            .select("id, first_name")
            .eq("id", user_id)
            .execute()
            .data
        )
        return Profile(**rows[0]) if rows else None

    def save_own_profile(self, access_token: str, user_id: str, first_name: str) -> None:
        supabase_client.user_client(access_token).table("profiles").upsert(
            {"id": user_id, "first_name": first_name, "is_18_plus": True}
        ).execute()
