"""0.13.0: Live-Chat – „zuletzt online“

Revision ID: 0011_last_seen
Revises: 0010_family_logo
Create Date: 2026-12-05 17:30:00+01:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_last_seen"
down_revision: str | None = "0010_family_logo"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "last_seen_at")
