"""0.11.0: Familienlogo (Foto mit Namen auf der Startseite)

Revision ID: 0010_family_logo
Revises: 0009_budget
Create Date: 2026-12-04 20:45:00+01:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_family_logo"
down_revision: str | None = "0009_budget"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("families", sa.Column("logo_path", sa.String(length=255), nullable=True))
    op.add_column(
        "families", sa.Column("logo_updated_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("families", sa.Column("logo_caption", sa.String(length=120), nullable=True))


def downgrade() -> None:
    op.drop_column("families", "logo_caption")
    op.drop_column("families", "logo_updated_at")
    op.drop_column("families", "logo_path")
