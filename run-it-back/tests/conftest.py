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
