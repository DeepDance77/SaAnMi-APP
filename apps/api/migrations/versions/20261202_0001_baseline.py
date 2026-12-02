"""Basis: Erweiterungen PostGIS, pgcrypto, citext und Systemtabelle app_meta

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # postgis  – Geodaten für den Family Locator (Phase 6)
    # pgcrypto – gen_random_uuid() für UUID-Primärschlüssel
    # citext   – Groß-/Kleinschreibung-unabhängige E-Mail/Benutzernamen (Phase 2)
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    op.execute("CREATE EXTENSION IF NOT EXISTS citext")

    op.create_table(
        "app_meta",
        sa.Column("key", sa.String(length=100), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("key", name=op.f("pk_app_meta")),
    )
    op.execute(
        "INSERT INTO app_meta (key, value) VALUES ('schema_baseline', '0001'), "
        "('installed_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'))"
    )


def downgrade() -> None:
    op.drop_table("app_meta")
    # Erweiterungen bleiben bewusst bestehen: Ein DROP EXTENSION postgis würde
    # spätere Geodaten löschen und benötigt Superuser-Rechte.
