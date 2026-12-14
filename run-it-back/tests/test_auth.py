"""Sign-in and profile pages, with Supabase replaced by small fakes."""

import time
import uuid
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app import auth, supabase_client
from app.main import app

SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
USER_ID = str(uuid.uuid4())


def make_token(sub=USER_ID, expires_in=3600, key=SIGNING_KEY, aud="authenticated"):
    claims = {"sub": sub, "aud": aud, "email": "maya@example.com", "exp": time.time() + expires_in}
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": "test"})


def make_session(token=None):
    return SimpleNamespace(
        access_token=token or make_token(),
        refresh_token="refresh-123",
        expires_in=3600,
        user=SimpleNamespace(id=USER_ID),
    )


class FakeQuery:
    def __init__(self, store):
        self.store = store

    def select(self, *_):
        return self

    def eq(self, *_):
        return self

    def upsert(self, row):
        self.store["upserted"] = row
        return self

    def execute(self):
        return SimpleNamespace(data=self.store.get("profiles", []))


class FakeAuth:
    def __init__(self, store):
        self.store = store

    def sign_in_with_otp(self, params):
        self.store["otp_sent_to"] = params["email"]

    def verify_otp(self, params):
        if params["token"] != "123456":
            raise ValueError("bad code")
        return SimpleNamespace(session=make_session())

    def refresh_session(self, refresh_token):
        if refresh_token != "refresh-123":
            raise ValueError("bad refresh token")
        return SimpleNamespace(session=make_session())


@pytest.fixture
def fake_supabase(monkeypatch):
    store = {}

    def fake_client(*_args, **_kwargs):
        return SimpleNamespace(auth=FakeAuth(store), table=lambda _name: FakeQuery(store))

    monkeypatch.setattr(supabase_client, "auth_client", fake_client)
    monkeypatch.setattr(supabase_client, "user_client", fake_client)
    signing = SimpleNamespace(key=SIGNING_KEY.public_key())
    monkeypatch.setattr(
        auth, "_jwks_client", lambda: SimpleNamespace(get_signing_key_from_jwt=lambda _t: signing)
    )
    return store


@pytest.fixture
def client():
    return TestClient(app, follow_redirects=False)


def test_valid_token_is_accepted(fake_supabase):
    assert auth.verify_access_token(make_token())["sub"] == USER_ID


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
def test_bad_tokens_are_rejected(fake_supabase, token):
    assert auth.verify_access_token(token) is None


def test_email_code_sign_in_sends_new_people_to_the_profile_form(fake_supabase, client):
    page = client.post("/signin/email", data={"email": " Maya@Example.com ", "next": "/e/abc"})
    assert page.status_code == 200
    assert fake_supabase["otp_sent_to"] == "maya@example.com"

    response = client.post(
        "/signin/verify", data={"email": "maya@example.com", "code": "123456", "next": "/e/abc"}
    )
    assert response.status_code == 303
    assert response.headers["location"] == "/profile/new?next=/e/abc"
    assert auth.ACCESS_COOKIE in response.cookies
    assert auth.REFRESH_COOKIE in response.cookies


def test_returning_people_go_straight_to_where_they_were_headed(fake_supabase, client):
    fake_supabase["profiles"] = [{"id": USER_ID}]
    response = client.post(
        "/signin/verify", data={"email": "maya@example.com", "code": "123456", "next": "/e/abc"}
    )
    assert response.headers["location"] == "/e/abc"


def test_wrong_code_shows_an_error(fake_supabase, client):
    response = client.post(
        "/signin/verify", data={"email": "maya@example.com", "code": "000000", "next": "/"}
    )
    assert response.status_code == 400
    assert "That code didn&#39;t work" in response.text


def test_sign_in_never_redirects_to_another_site(fake_supabase, client):
    fake_supabase["profiles"] = [{"id": USER_ID}]
    response = client.post(
        "/signin/verify",
        data={"email": "maya@example.com", "code": "123456", "next": "//evil.example"},
    )
    assert response.headers["location"] == "/"


def test_profile_form_needs_sign_in(fake_supabase, client):
    response = client.get("/profile/new?next=/e/abc")
    assert response.status_code == 303
    assert response.headers["location"] == "/signin?next=/profile/new%3Fnext%3D/e/abc"


def test_expired_access_token_is_refreshed(fake_supabase, client):
    client.cookies.set(auth.ACCESS_COOKIE, make_token(expires_in=-60))
    client.cookies.set(auth.REFRESH_COOKIE, "refresh-123")
    response = client.get("/profile/new")
    assert response.status_code == 200
    assert auth.ACCESS_COOKIE in response.cookies


def test_profile_needs_a_name_and_18_plus(fake_supabase, client):
    client.cookies.set(auth.ACCESS_COOKIE, make_token())
    response = client.post("/profile/new", data={"first_name": "  ", "next": "/"})
    assert response.status_code == 400
    assert "first name" in response.text
    assert "18" in response.text
    assert "upserted" not in fake_supabase


def test_profile_is_saved_and_carries_on(fake_supabase, client):
    client.cookies.set(auth.ACCESS_COOKIE, make_token())
    response = client.post(
        "/profile/new", data={"first_name": " Maya ", "is_18_plus": "true", "next": "/e/abc"}
    )
    assert response.status_code == 303
    assert response.headers["location"] == "/e/abc"
    assert fake_supabase["upserted"] == {"id": USER_ID, "first_name": "Maya", "is_18_plus": True}


def test_sign_out_clears_cookies(client):
    response = client.post("/signout")
    assert response.status_code == 303
    assert 'rib_access=""' in response.headers.get_list("set-cookie")[0] or (
        "Max-Age=0" in response.headers.get_list("set-cookie")[0]
    )


def test_google_sign_in_starts_a_pkce_flow(monkeypatch, client):
    from app.config import get_settings

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
    get_settings.cache_clear()
    try:
        response = client.get("/signin/google?next=/e/abc")
    finally:
        get_settings.cache_clear()

    assert response.status_code == 303
    location = response.headers["location"]
    assert location.startswith("https://example.supabase.co/auth/v1/authorize?")
    assert "provider=google" in location
    assert "code_challenge=" in location
    assert response.cookies.get("rib_pkce")


def test_google_callback_without_a_started_sign_in_goes_back_to_sign_in(client):
    response = client.get("/auth/callback?code=abc&next=/e/abc")
    assert response.status_code == 303
    assert response.headers["location"] == "/signin?next=/e/abc"
