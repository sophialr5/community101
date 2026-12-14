"""Sign-in and profile pages, run against the mock backend."""

import re

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.main import app


@pytest.fixture
def client():
    return TestClient(app, follow_redirects=False)


def get_code(client, email="maya@example.com", next_path="/e/abc"):
    page = client.post("/signin/email", data={"email": email, "next": next_path})
    assert page.status_code == 200
    return re.search(r"your code is <strong>(\d{6})</strong>", page.text).group(1)


def sign_in(client, email="maya@example.com", next_path="/e/abc"):
    code = get_code(client, email, next_path)
    return client.post("/signin/verify", data={"email": email, "code": code, "next": next_path})


def test_demo_mode_shows_the_code_and_a_banner(client):
    page = client.post("/signin/email", data={"email": "maya@example.com", "next": "/"})
    assert "Demo mode: your code is" in page.text
    assert "data resets when the server restarts" in page.text


def test_demo_mode_hides_google(client):
    assert "Continue with Google" not in client.get("/signin").text
    response = client.get("/signin/google")
    assert response.status_code == 400
    assert "isn&#39;t set up yet" in response.text


def test_email_code_sign_in_sends_new_people_to_the_profile_form(client):
    response = sign_in(client)
    assert response.status_code == 303
    assert response.headers["location"] == "/profile/new?next=/e/abc"
    assert auth.ACCESS_COOKIE in response.cookies
    assert auth.REFRESH_COOKIE in response.cookies


def test_returning_people_go_straight_to_where_they_were_headed(client):
    sign_in(client)
    client.post("/profile/new", data={"first_name": "Maya", "is_18_plus": "true", "next": "/"})
    client.cookies.clear()

    response = sign_in(client)
    assert response.headers["location"] == "/e/abc"


def test_emails_are_matched_case_insensitively(client):
    code = get_code(client, email=" Maya@Example.com ")
    response = client.post(
        "/signin/verify", data={"email": "maya@example.com", "code": code, "next": "/"}
    )
    assert response.status_code == 303


def test_wrong_code_shows_an_error(client):
    get_code(client)
    response = client.post(
        "/signin/verify", data={"email": "maya@example.com", "code": "000000x", "next": "/"}
    )
    assert response.status_code == 400
    assert "That code didn&#39;t work" in response.text


def test_a_code_works_only_once(client):
    code = get_code(client)
    data = {"email": "maya@example.com", "code": code, "next": "/"}
    assert client.post("/signin/verify", data=data).status_code == 303
    assert client.post("/signin/verify", data=data).status_code == 400


def test_sign_in_never_redirects_to_another_site(client):
    response = sign_in(client, next_path="//evil.example")
    assert response.headers["location"] == "/profile/new?next=/"


def test_profile_form_needs_sign_in(client):
    response = client.get("/profile/new?next=/e/abc")
    assert response.status_code == 303
    assert response.headers["location"] == "/signin?next=/profile/new%3Fnext%3D/e/abc"


def test_expired_access_token_is_refreshed(client, mock_backend):
    response = sign_in(client)
    mock_backend.expire_access_token(response.cookies[auth.ACCESS_COOKIE])

    page = client.get("/profile/new")
    assert page.status_code == 200
    assert auth.ACCESS_COOKIE in page.cookies


def test_bad_refresh_token_signs_you_out(client):
    client.cookies.set(auth.REFRESH_COOKIE, "made-up")
    response = client.get("/profile/new")
    assert response.status_code == 303
    assert any("rib_refresh" in c for c in response.headers.get_list("set-cookie"))


def test_profile_needs_a_name_and_18_plus(client, mock_backend):
    response = sign_in(client)
    user_id = mock_backend.verify_access_token(response.cookies[auth.ACCESS_COOKIE]).user_id

    page = client.post("/profile/new", data={"first_name": "  ", "next": "/"})
    assert page.status_code == 400
    assert "first name" in page.text
    assert "18" in page.text
    assert mock_backend._profiles.get(user_id) is None


def test_profile_is_saved_and_carries_on(client, mock_backend):
    token = sign_in(client).cookies[auth.ACCESS_COOKIE]
    response = client.post(
        "/profile/new", data={"first_name": " Maya ", "is_18_plus": "true", "next": "/e/abc"}
    )
    assert response.status_code == 303
    assert response.headers["location"] == "/e/abc"
    user_id = mock_backend.verify_access_token(token).user_id
    assert mock_backend.get_own_profile(token, user_id).first_name == "Maya"


def test_sign_out_clears_cookies(client):
    sign_in(client)
    response = client.post("/signout")
    assert response.status_code == 303
    cookies = " ".join(response.headers.get_list("set-cookie"))
    assert "rib_access" in cookies and "rib_refresh" in cookies


def test_google_callback_without_a_started_sign_in_goes_back_to_sign_in(client):
    response = client.get("/auth/callback?code=abc&next=/e/abc")
    assert response.status_code == 303
    assert response.headers["location"] == "/signin?next=/e/abc"


def test_people_with_a_profile_skip_the_profile_form(client):
    sign_in(client)
    client.post("/profile/new", data={"first_name": "Maya", "is_18_plus": "true", "next": "/"})
    response = client.get("/profile/new?next=/e/abc")
    assert response.status_code == 303
    assert response.headers["location"] == "/e/abc"
