"""The Supabase backend's own logic, without a real project: token checks and
the start of Google sign-in. No network calls are made."""

import time
import uuid
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from app.backends import supabase as supabase_backend
from app.config import get_settings

SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
USER_ID = str(uuid.uuid4())


def make_token(expires_in=3600, key=SIGNING_KEY, aud="authenticated"):
    claims = {
        "sub": USER_ID,
        "aud": aud,
        "email": "maya@example.com",
        "exp": time.time() + expires_in,
    }
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": "test"})


@pytest.fixture
def backend(monkeypatch):
    signing = SimpleNamespace(key=SIGNING_KEY.public_key())
    monkeypatch.setattr(
        supabase_backend,
        "_jwks_client",
        lambda: SimpleNamespace(get_signing_key_from_jwt=lambda _token: signing),
    )
    return supabase_backend.SupabaseBackend()


def test_valid_token_is_accepted(backend):
    claims = backend.verify_access_token(make_token())
    assert claims.user_id == USER_ID
    assert claims.email == "maya@example.com"


@pytest.mark.parametrize(
    "token",
    [
        make_token(expires_in=-60),
        make_token(key=ec.generate_private_key(ec.SECP256R1())),
        make_token(aud="anon"),
        "not-a-jwt",
    ],
    ids=["expired", "wrong-signer", "wrong-audience", "garbage"],
)
def test_bad_tokens_are_rejected(backend, token):
    assert backend.verify_access_token(token) is None


def test_google_sign_in_starts_a_pkce_flow(monkeypatch, backend):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
    get_settings.cache_clear()

    url, verifier = backend.start_google_sign_in("http://localhost:8000/auth/callback")

    assert url.startswith("https://example.supabase.co/auth/v1/authorize?")
    assert "provider=google" in url
    assert "code_challenge=" in url
    assert len(verifier) >= 43
