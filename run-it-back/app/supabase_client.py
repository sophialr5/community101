"""Supabase clients.

Three kinds, matching the privacy rules in the architecture doc:

- auth_client(): signed-out client for sign-in calls (email codes, Google).
- user_client(access_token): acts as the signed-in person, so Postgres
  row-level security decides what they can read. Use this for almost everything.
- service_client(): uses the secret key and bypasses row-level security. Only
  for background jobs and admin work such as the nightly report rollup. Never
  hand its results to a page without checking who is asking.

Each request gets fresh clients, so one person's session can never leak into
another person's request.
"""

from supabase import Client, ClientOptions, create_client
from supabase_auth import SyncMemoryStorage

from app.config import get_settings


class SupabaseNotConfigured(RuntimeError):
    pass


def _options(storage: SyncMemoryStorage | None = None) -> ClientOptions:
    return ClientOptions(
        auto_refresh_token=False,
        persist_session=False,
        flow_type="pkce",
        storage=storage or SyncMemoryStorage(),
    )


def _require_config() -> None:
    if not get_settings().supabase_configured:
        raise SupabaseNotConfigured("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env")


def auth_client(storage: SyncMemoryStorage | None = None) -> Client:
    _require_config()
    settings = get_settings()
    return create_client(
        settings.supabase_url, settings.supabase_publishable_key, _options(storage)
    )


def user_client(access_token: str) -> Client:
    client = auth_client()
    client.postgrest.auth(access_token)
    return client


def service_client() -> Client:
    _require_config()
    settings = get_settings()
    if not settings.supabase_secret_key:
        raise SupabaseNotConfigured("Set SUPABASE_SECRET_KEY in .env")
    return create_client(settings.supabase_url, settings.supabase_secret_key, _options())
