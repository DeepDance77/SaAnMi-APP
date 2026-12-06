"""0.17.0: Einkauf – Vorschläge und Erinnerungen

Vorschläge werden aus den bisher eingetragenen Artikeln vorbefüllt (je Familie und Name einer).

Revision ID: 0013_shopping_suggestions
Revises: 0012_dashboard_widgets
Create Date: 2026-12-06 16:00:00+01:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, UUID

revision: str = "0013_shopping_suggestions"
down_revision: str | None = "0012_dashboard_widgets"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _base() -> list[sa.Column]:
    return [
        sa.Column(
            "id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")
        ),
        sa.Column(
            "family_id",
            UUID(as_uuid=True),
            sa.ForeignKey("families.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "shopping_suggestions",
        *_base(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("name_key", sa.String(120), nullable=False),
        sa.Column("quantity", sa.String(40)),
        sa.Column("store_id", UUID(as_uuid=True), sa.ForeignKey("stores.id", ondelete="SET NULL")),
        sa.Column("use_count", sa.Integer, nullable=False, server_default=sa.text("1")),
        sa.Column(
            "last_used_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "uq_shopping_suggestions_family_key",
        "shopping_suggestions",
        ["family_id", "name_key"],
        unique=True,
    )
    op.create_table(
        "shopping_reminders",
        *_base(),
        sa.Column("remind_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "recipient_ids",
            ARRAY(UUID(as_uuid=True)),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
        sa.Column("created_by", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_shopping_reminders_due", "shopping_reminders", ["sent_at", "remind_at"])
    # Vorschläge aus bisherigen Artikeln: jüngster Eintrag je Name gibt Schreibweise/Geschäft vor
    op.execute(
        """
        INSERT INTO shopping_suggestions
               (family_id, name, name_key, quantity, store_id, use_count, last_used_at)
        SELECT family_id, name, name_key, quantity, store_id, n, last_used
          FROM (
            SELECT l.family_id, i.name, lower(i.name) AS name_key, i.quantity, i.store_id,
                   count(*) OVER w AS n, max(i.created_at) OVER w AS last_used,
                   row_number() OVER (PARTITION BY l.family_id, lower(i.name)
                                      ORDER BY i.created_at DESC) AS rn
              FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id
            WINDOW w AS (PARTITION BY l.family_id, lower(i.name))
          ) s
         WHERE rn = 1
        """
    )


def downgrade() -> None:
    op.drop_index("ix_shopping_reminders_due", table_name="shopping_reminders")
    op.drop_table("shopping_reminders")
    op.drop_index("uq_shopping_suggestions_family_key", table_name="shopping_suggestions")
    op.drop_table("shopping_suggestions")
