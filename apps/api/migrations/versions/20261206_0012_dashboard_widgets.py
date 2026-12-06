"""0.16.0: Dashboard – neue Kacheln „Urlaub“ und „Wunschlisten“

Wer seine Startseite schon angepasst hat, bekommt die neuen Kacheln ans Ende seiner
gespeicherten Auswahl gehängt (sonst wären sie unsichtbar, bis man sie selbst einschaltet).
Ausschalten geht wie immer unter „Startseite anpassen“.

Revision ID: 0012_dashboard_widgets
Revises: 0011_last_seen
Create Date: 2026-12-06 12:00:00+01:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_dashboard_widgets"
down_revision: str | None = "0011_last_seen"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW = ("trips", "wishlists")

ADD = sa.text(
    """
    UPDATE users
       SET settings = jsonb_set(
             settings, '{dashboard_widgets}',
             (settings->'dashboard_widgets') || jsonb_build_array(CAST(:w AS text)))
     WHERE jsonb_typeof(settings->'dashboard_widgets') = 'array'
       AND NOT (settings->'dashboard_widgets') @> jsonb_build_array(CAST(:w AS text))
    """
)
REMOVE = sa.text(
    """
    UPDATE users
       SET settings = jsonb_set(settings, '{dashboard_widgets}',
                                (settings->'dashboard_widgets') - CAST(:w AS text))
     WHERE jsonb_typeof(settings->'dashboard_widgets') = 'array'
    """
)


def upgrade() -> None:
    for w in NEW:
        op.get_bind().execute(ADD, {"w": w})


def downgrade() -> None:
    for w in NEW:
        op.get_bind().execute(REMOVE, {"w": w})
