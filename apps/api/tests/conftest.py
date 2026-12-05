import os
from pathlib import Path

import pytest

# Tests laufen immer in der Testumgebung, unabhängig von einer lokalen .env
os.environ["SAANMI_ENV"] = "test"
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://invalid:invalid@127.0.0.1:1/invalid")

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
API_DIR = Path(__file__).resolve().parents[1]
STRONG_PASSWORD = "Sicheres-Passwort-123"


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
    from app.core import ratelimit

    for limiter in (
        ratelimit.login_limiter,
        ratelimit.refresh_limiter,
        ratelimit.sensitive_limiter,
        ratelimit.shortcut_limiter,
        ratelimit.apk_download_limiter,
    ):
        limiter.reset()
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


@pytest.fixture
def db_ready(pg_url, tmp_path, monkeypatch):
    """Schema auf neuestem Stand, alle Fachdaten geleert, eigenes Upload-Verzeichnis."""
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, text

    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "migrations"))
    cfg.attributes["database_url"] = pg_url
    command.upgrade(cfg, "head")
    engine = create_engine(pg_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE security_events, auth_sessions, user_permissions, users, families CASCADE"
            )
        )
    engine.dispose()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    _clear_caches()
    return pg_url


@pytest.fixture
def db(db_ready):
    from app.db.session import _session_factory

    session = _session_factory()()
    yield session
    session.close()


@pytest.fixture
def family(db):
    from app.modules.users import service

    f = service.create_family(db, "Familie Test")
    db.commit()
    return f


@pytest.fixture
def make_user(db, family):
    from app.modules.users import service

    counter = {"n": 0}

    def _make(
        role: str = "adult",
        username: str | None = None,
        password: str = STRONG_PASSWORD,
        family_id=None,
    ):
        counter["n"] += 1
        name = username or f"{role}{counter['n']}"
        user = service.create_user(
            db,
            family_id=family_id or family.id,
            username=name,
            email=f"{name}@example.de",
            first_name=name.capitalize(),
            last_name="Test",
            role=role,
            password=password,
        )
        db.commit()
        return user

    return _make


@pytest.fixture
def login(client):
    def _login(username: str, password: str = STRONG_PASSWORD, client_type: str = "native"):
        r = client.post(
            "/api/v1/auth/login",
            json={"login": username, "password": password, "client": client_type},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        return {"Authorization": f"Bearer {body['access_token']}"}, body

    return _login


def next_event(ws, skip=("presence",)):
    """Nächstes WebSocket-Ereignis, Online-Meldungen (seit 0.13.0) überspringen."""
    while True:
        ev = ws.receive_json()
        if ev.get("type") not in skip:
            return ev
