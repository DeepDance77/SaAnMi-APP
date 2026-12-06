"""Integrationstests gegen eine echte PostgreSQL-Datenbank mit PostGIS.

Ausführen mit:
  TEST_DATABASE_URL=postgresql+psycopg://saanmi:saanmi@localhost:5432/saanmi_test pytest
"""

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

pytestmark = pytest.mark.integration

API_DIR = Path(__file__).resolve().parents[1]


def _alembic(url: str) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "migrations"))
    cfg.attributes["database_url"] = url
    return cfg


@pytest.fixture
def migrated(pg_url):
    cfg = _alembic(pg_url)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield pg_url


def test_migration_legt_erweiterungen_und_tabelle_an(migrated):
    engine = create_engine(migrated)
    with engine.connect() as conn:
        ext = set(conn.execute(text("SELECT extname FROM pg_extension")).scalars())
        assert {"postgis", "pgcrypto", "citext"} <= ext
        assert "app_meta" in inspect(conn).get_table_names()
        baseline = conn.execute(
            text("SELECT value FROM app_meta WHERE key='schema_baseline'")
        ).scalar_one()
        assert baseline == "0001"
    engine.dispose()


def test_postgis_berechnet_entfernungen(migrated):
    """Plausibilitätstest für den späteren Family Locator (Geofencing-Grundlage)."""
    engine = create_engine(migrated)
    with engine.connect() as conn:
        # Brandenburger Tor -> Berliner Fernsehturm, ca. 2,3 km
        meters = conn.execute(
            text(
                "SELECT ST_Distance("
                "ST_SetSRID(ST_MakePoint(13.377704, 52.516275), 4326)::geography,"
                "ST_SetSRID(ST_MakePoint(13.409419, 52.520817), 4326)::geography)"
            )
        ).scalar_one()
        assert 2100 < meters < 2300
        inside = conn.execute(
            text(
                "SELECT ST_DWithin("
                "ST_SetSRID(ST_MakePoint(13.3777, 52.5163), 4326)::geography,"
                "ST_SetSRID(ST_MakePoint(13.377704, 52.516275), 4326)::geography, 100)"
            )
        ).scalar_one()
        assert inside is True
    engine.dispose()


def test_downgrade_und_erneutes_upgrade(migrated):
    cfg = _alembic(migrated)
    command.downgrade(cfg, "base")
    engine = create_engine(migrated)
    with engine.connect() as conn:
        assert "app_meta" not in inspect(conn).get_table_names()
    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        assert "app_meta" in inspect(conn).get_table_names()
    engine.dispose()


def test_modelle_und_migrationen_sind_synchron(migrated):
    """Autogenerate darf keine Unterschiede finden – sonst fehlt eine Migration."""
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext

    import app.models  # noqa: F401
    from app.db.base import Base

    engine = create_engine(migrated)
    with engine.connect() as conn:
        ctx = MigrationContext.configure(
            conn,
            opts={
                "compare_type": True,
                "include_object": lambda o, n, t, r, c: (
                    not (t == "table" and n in {"spatial_ref_sys"})
                ),
            },
        )
        diff = compare_metadata(ctx, Base.metadata)
    engine.dispose()
    assert diff == []


def test_readiness_mit_datenbank_ok(migrated, client):
    r = client.get("/api/v1/health/ready")
    assert r.status_code == 200
    body = r.json()
    assert body["database"] == "ok"
    assert body["postgis"]


def test_migration_0012_haengt_neue_kacheln_an_gespeicherte_auswahl(migrated):
    """0.16.0: Wer seine Startseite angepasst hat, bekommt „Urlaub“ und „Wunschlisten“ dazu."""
    cfg = _alembic(migrated)
    command.downgrade(cfg, "0011_last_seen")
    engine = create_engine(migrated)
    with engine.begin() as conn:
        fid = conn.execute(
            text("INSERT INTO families (name) VALUES ('Muster') RETURNING id")
        ).scalar()
        for name, settings in (
            ("eigen", '{"theme": "dark", "dashboard_widgets": ["tasks", "family"]}'),
            ("standard", '{"theme": "system", "dashboard_widgets": null}'),
            ("leer", "{}"),
        ):
            conn.execute(
                text(
                    "INSERT INTO users (username, email, first_name, last_name, family_id,"
                    " password_hash, role, settings) VALUES (:u, :e, 'X', 'Y', :f, 'x', 'adult',"
                    " CAST(:s AS jsonb))"
                ),
                {"u": name, "e": f"{name}@example.org", "f": fid, "s": settings},
            )
    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        got = dict(conn.execute(text("SELECT username::text, settings FROM users")).all())
    assert got["eigen"] == {
        "theme": "dark",
        "dashboard_widgets": ["tasks", "family", "trips", "wishlists"],
    }
    assert got["standard"] == {"theme": "system", "dashboard_widgets": None}
    assert got["leer"] == {}
    command.downgrade(cfg, "0011_last_seen")
    with engine.connect() as conn:
        eigen = conn.execute(text("SELECT settings FROM users WHERE username = 'eigen'")).scalar()
    assert eigen["dashboard_widgets"] == ["tasks", "family"]
    command.upgrade(cfg, "head")
    engine.dispose()


def test_migration_0013_fuellt_vorschlaege_aus_bisherigen_artikeln(migrated):
    """0.17.0: Bisher eingetragene Artikel werden zu Vorschlägen (je Name einer, jüngster zählt)."""
    cfg = _alembic(migrated)
    command.downgrade(cfg, "0012_dashboard_widgets")
    engine = create_engine(migrated)
    with engine.begin() as conn:
        fid = conn.execute(
            text("INSERT INTO families (name) VALUES ('Muster') RETURNING id")
        ).scalar()
        lid = conn.execute(
            text("INSERT INTO shopping_lists (family_id, name) VALUES (:f, 'L') RETURNING id"),
            {"f": fid},
        ).scalar()
        for i, (name, qty) in enumerate([("milch", "1 l"), ("Brot", None), ("Milch", "2 l")]):
            conn.execute(
                text(
                    "INSERT INTO shopping_items (list_id, name, quantity, created_at)"
                    " VALUES (:l, :n, :q, now() + make_interval(mins => :i))"
                ),
                {"l": lid, "n": name, "q": qty, "i": i},
            )
    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT name, quantity, use_count FROM shopping_suggestions ORDER BY name")
        ).all()
    assert [tuple(r) for r in rows] == [("Brot", None, 1), ("Milch", "2 l", 2)]
    command.downgrade(cfg, "0012_dashboard_widgets")
    command.upgrade(cfg, "head")
    engine.dispose()
