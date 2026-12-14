"""Supabase clients.

Two kinds, matching the privacy rules in the architecture doc:

- user_client(access_token): acts as the signed-in person, so Postgres row-level
  security decides what they can read. Use this for almost everything.
- service_client(): bypasses row-level security. Only for background jobs and
  admin work such as the nightly report rollup. Never hand its results to a page
  without checking who is asking.
"""

from supabase import Client, create_client

from app.config import get_settings


class SupabaseNotConfigured(RuntimeError):
    pass


def _require_config() -> None:
    if not get_settings().supabase_configured:
        raise SupabaseNotConfigured("Set SUPABASE_URL and SUPABASE_ANON_KEY in .env")


def user_client(access_token: str) -> Client:
    _require_config()
    settings = get_settings()
    client = create_client(settings.supabase_url, settings.supabase_anon_key)
    client.postgrest.auth(access_token)
    return client


def service_client() -> Client:
    _require_config()
    settings = get_settings()
    if not settings.supabase_service_role_key:
        raise SupabaseNotConfigured("Set SUPABASE_SERVICE_ROLE_KEY in .env")
    return create_client(settings.supabase_url, settings.supabase_service_role_key)
