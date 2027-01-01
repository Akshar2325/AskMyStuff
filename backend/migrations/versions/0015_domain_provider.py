"""two ways to connect a domain: Custom Domain API or our own Caddy

Revision ID: 0015
Revises: 0014
"""
import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "own_domains", sa.Column("provider", sa.Text(), server_default="hosted", nullable=False)
    )
    op.add_column(
        "own_domains", sa.Column("proven", sa.Boolean(), server_default="false", nullable=False)
    )


def downgrade() -> None:
    # The version before knows only Custom Domain API, and would look for these there.
    op.execute("DELETE FROM own_domains WHERE provider <> 'hosted'")
    op.drop_column("own_domains", "proven")
    op.drop_column("own_domains", "provider")
