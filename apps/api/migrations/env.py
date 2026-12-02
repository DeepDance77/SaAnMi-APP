"""Alembic-Umgebung. Liest die Datenbank-URL aus der Anwendungskonfiguration."""

from alembic import context
from sqlalchemy import create_engine, pool

import app.models  # noqa: F401  (registriert alle Modelle)
from app.core.config import get_settings
from app.db.base import Base

config = context.config
target_metadata = Base.metadata

# PostGIS legt eigene Tabellen/Schemas an – diese nie von Autogenerate anfassen lassen
_POSTGIS_TABLES = {"spatial_ref_sys", "geometry_columns", "geography_columns"}


def include_object(obj, name, type_, reflected, compare_to):  # noqa: ANN001
    if type_ == "table" and name in _POSTGIS_TABLES:
        return False
    return True


def _url() -> str:
    return config.attributes.get("database_url") or get_settings().database_url


def run_migrations_offline() -> None:
    context.configure(
        url=_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_url(), poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_object=include_object,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
