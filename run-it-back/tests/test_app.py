import pytest
from fastapi.testclient import TestClient

from app import supabase_client
from app.config import get_settings
from app.main import app

client = TestClient(app)


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_home_page_renders():
    response = client.get("/")
    assert response.status_code == 200
    assert "Run It Back" in response.text


def test_pages_are_not_indexed():
    response = client.get("/")
    assert response.headers["X-Robots-Tag"] == "noindex, nofollow"


def test_supabase_client_refuses_without_config(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "")
    get_settings.cache_clear()
    with pytest.raises(supabase_client.SupabaseNotConfigured):
        supabase_client.service_client()
    get_settings.cache_clear()


@pytest.mark.parametrize(
    ("data_backend", "url", "key", "expect_mock"),
    [
        ("auto", "", "", True),
        ("auto", "https://example.supabase.co", "sb_publishable_x", False),
        ("mock", "https://example.supabase.co", "sb_publishable_x", True),
        ("supabase", "https://example.supabase.co", "sb_publishable_x", False),
    ],
)
def test_backend_choice(monkeypatch, data_backend, url, key, expect_mock):
    monkeypatch.setenv("DATA_BACKEND", data_backend)
    monkeypatch.setenv("SUPABASE_URL", url)
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", key)
    get_settings.cache_clear()
    assert get_settings().use_mock_backend is expect_mock
