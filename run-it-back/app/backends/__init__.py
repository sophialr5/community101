"""Where the app's data lives.

Pages never talk to Supabase directly. They ask the backend, which is one of:

- SupabaseBackend: the real thing. Postgres with row-level security, Supabase Auth.
- MockBackend: everything in memory, for trying the app without a Supabase
  project. Sign-in codes appear on screen instead of by email, and all data
  disappears when the server restarts.

DATA_BACKEND in .env picks one. Left as "auto", the app uses Supabase when its
keys are set and the mock otherwise.
"""

from functools import lru_cache

from app.backends.base import (
    Attendee,
    AuthError,
    Backend,
    CheckInError,
    Event,
    Group,
    NotAllowed,
    NotFound,
    Photo,
    Profile,
    Session,
)
from app.config import get_settings

__all__ = [
    "Attendee",
    "AuthError",
    "Backend",
    "CheckInError",
    "Event",
    "Group",
    "NotAllowed",
    "NotFound",
    "Photo",
    "Profile",
    "Session",
    "get_backend",
]


@lru_cache
def get_backend() -> Backend:
    if get_settings().use_mock_backend:
        from app.backends.mock import MockBackend

        return MockBackend()

    from app.backends.supabase import SupabaseBackend

    return SupabaseBackend()
