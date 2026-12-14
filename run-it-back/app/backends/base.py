"""The contract both backends follow. Adding a feature means adding a method
here, then writing it once for Supabase and once for the mock."""

from dataclasses import dataclass
from typing import Protocol


class AuthError(Exception):
    """Sign-in failed: a wrong code, an expired link, a bad token."""


@dataclass(frozen=True)
class Session:
    access_token: str
    refresh_token: str
    expires_in: int  # seconds until the access token expires
    user_id: str
    email: str | None


@dataclass(frozen=True)
class Claims:
    """What a valid access token says about who is calling."""

    user_id: str
    email: str | None


@dataclass(frozen=True)
class Profile:
    id: str
    first_name: str


class Backend(Protocol):
    is_demo: bool
    supports_google: bool

    # Sign-in
    def send_email_code(self, email: str) -> str | None:
        """Send a sign-in code. The mock returns the code so the page can show it."""

    def verify_email_code(self, email: str, code: str) -> Session: ...

    def start_google_sign_in(self, redirect_to: str) -> tuple[str, str]:
        """Returns (url to send the person to, verifier to keep until the callback)."""

    def finish_google_sign_in(self, code: str, verifier: str) -> Session: ...

    def refresh(self, refresh_token: str) -> Session: ...

    def verify_access_token(self, token: str) -> Claims | None: ...

    # Profiles. Every call acts as the signed-in person (access_token).
    def get_own_profile(self, access_token: str, user_id: str) -> Profile | None: ...

    def save_own_profile(self, access_token: str, user_id: str, first_name: str) -> None: ...
