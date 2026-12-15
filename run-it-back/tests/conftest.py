import pytest

from app.backends import get_backend
from app.config import get_settings


@pytest.fixture(autouse=True)
def mock_backend(monkeypatch):
    """Every test starts with a fresh, empty mock backend, whatever is in .env."""
    monkeypatch.setenv("DATA_BACKEND", "mock")
    get_settings.cache_clear()
    get_backend.cache_clear()
    yield get_backend()
    get_settings.cache_clear()
    get_backend.cache_clear()


@pytest.fixture
def person():
    """Signs a new person in with a profile and returns their own browser."""
    import re

    from fastapi.testclient import TestClient

    from app.main import app

    def make(first_name, email=None):
        browser = TestClient(app, follow_redirects=False)
        email = email or f"{first_name.lower()}@example.com"
        page = browser.post("/signin/email", data={"email": email, "next": "/"})
        code = re.search(r"your code is <strong>(\d{6})</strong>", page.text).group(1)
        browser.post("/signin/verify", data={"email": email, "code": code, "next": "/"})
        browser.post(
            "/profile/new", data={"first_name": first_name, "is_18_plus": "true", "next": "/"}
        )
        return browser

    return make
