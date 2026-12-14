"""An in-memory stand-in for Supabase, for trying the app without a project.

Nothing is emailed and nothing is saved to disk: sign-in codes are shown on the
page, and everything resets when the server restarts. The privacy rules are
enforced and tested in the real database (supabase/migrations, tests/db), not
here, so use this for clicking around, not for checking who can see what.
"""

import secrets
import threading
import time
import uuid

from app.backends.base import AuthError, Claims, Profile, Session

ACCESS_TOKEN_SECONDS = 3600
DEMO_CODE_LENGTH = 6


class MockBackend:
    is_demo = True
    supports_google = False

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._users_by_email: dict[str, str] = {}
        self._pending_codes: dict[str, str] = {}
        self._access_tokens: dict[str, tuple[str, float]] = {}  # token -> (user id, expiry)
        self._refresh_tokens: dict[str, str] = {}  # token -> user id
        self._profiles: dict[str, Profile] = {}

    # Sign-in

    def send_email_code(self, email: str) -> str:
        code = "".join(secrets.choice("0123456789") for _ in range(DEMO_CODE_LENGTH))
        with self._lock:
            self._pending_codes[email] = code
        return code

    def verify_email_code(self, email: str, code: str) -> Session:
        with self._lock:
            if not code or self._pending_codes.get(email) != code:
                raise AuthError("wrong code")
            del self._pending_codes[email]
            user_id = self._users_by_email.setdefault(email, str(uuid.uuid4()))
        return self._new_session(user_id)

    def start_google_sign_in(self, redirect_to: str) -> tuple[str, str]:
        raise AuthError("Google sign-in needs a Supabase project")

    def finish_google_sign_in(self, code: str, verifier: str) -> Session:
        raise AuthError("Google sign-in needs a Supabase project")

    def refresh(self, refresh_token: str) -> Session:
        with self._lock:
            user_id = self._refresh_tokens.pop(refresh_token, None)
        if user_id is None:
            raise AuthError("unknown refresh token")
        return self._new_session(user_id)

    def verify_access_token(self, token: str) -> Claims | None:
        with self._lock:
            entry = self._access_tokens.get(token)
            if entry is None or entry[1] < time.time():
                return None
            user_id = entry[0]
            email = next((e for e, uid in self._users_by_email.items() if uid == user_id), None)
        return Claims(user_id=user_id, email=email)

    def _new_session(self, user_id: str) -> Session:
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        with self._lock:
            self._access_tokens[access] = (user_id, time.time() + ACCESS_TOKEN_SECONDS)
            self._refresh_tokens[refresh] = user_id
            email = next((e for e, uid in self._users_by_email.items() if uid == user_id), None)
        return Session(access, refresh, ACCESS_TOKEN_SECONDS, user_id, email)

    def expire_access_token(self, token: str) -> None:
        """For tests: make a token look expired."""
        with self._lock:
            user_id, _ = self._access_tokens[token]
            self._access_tokens[token] = (user_id, time.time() - 1)

    # Profiles

    def _caller(self, access_token: str, user_id: str) -> None:
        claims = self.verify_access_token(access_token)
        if claims is None or claims.user_id != user_id:
            raise AuthError("not signed in as this person")

    def get_own_profile(self, access_token: str, user_id: str) -> Profile | None:
        self._caller(access_token, user_id)
        return self._profiles.get(user_id)

    def save_own_profile(self, access_token: str, user_id: str, first_name: str) -> None:
        self._caller(access_token, user_id)
        with self._lock:
            self._profiles[user_id] = Profile(id=user_id, first_name=first_name)
