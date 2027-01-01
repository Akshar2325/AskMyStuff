"""the id of a domain at CNAMEs.dev

Revision ID: 0014
Revises: 0013
"""
import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("own_domains", sa.Column("provider_id", sa.Text(), nullable=True))
    op.create_unique_constraint("uq_own_domains_provider_id", "own_domains", ["provider_id"])
    # A domain from the time of Vercel does not lead to CNAMEs.dev. Without an owner it serves
    # nothing and is cleared away, and its owner can connect it again. Stopping here instead would
    # keep the whole API from starting.
    op.execute("DELETE FROM share_names")
    op.execute("UPDATE own_domains SET user_id = NULL")


def downgrade() -> None:
    op.drop_constraint("uq_own_domains_provider_id", "own_domains", type_="unique")
    op.drop_column("own_domains", "provider_id")
