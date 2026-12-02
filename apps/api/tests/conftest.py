import os

import pytest

# Tests laufen immer in der Testumgebung, unabhängig von einer lokalen .env
os.environ["SAANMI_ENV"] = "test"
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://invalid:invalid@127.0.0.1:1/invalid")

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")


def _clear_caches() -> None:
    from app.core.config import get_settings
    from app.db.session import _session_factory, get_engine

    if get_engine.cache_info().currsize:
        get_engine().dispose()
    get_settings.cache_clear()
    get_engine.cache_clear()
    _session_factory.cache_clear()


@pytest.fixture(autouse=True)
def _fresh_settings():
    _clear_caches()
    yield
    _clear_caches()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c


@pytest.fixture
def pg_url(monkeypatch):
    """Echte PostgreSQL/PostGIS-Datenbank. Ohne TEST_DATABASE_URL wird übersprungen."""
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL nicht gesetzt – Integrationstest übersprungen")
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    _clear_caches()
    return TEST_DATABASE_URL
