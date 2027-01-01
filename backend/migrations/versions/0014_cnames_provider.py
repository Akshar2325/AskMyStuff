"""Store provider domain identifiers.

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
    # Never reinterpret existing Vercel records as CNAMEs.dev registrations.
    if op.get_bind().scalar(sa.text("SELECT count(*) FROM own_domains")):
        raise RuntimeError("Disconnect all legacy domains and finish their cleanup before migration.")
    op.add_column("own_domains", sa.Column("provider_id", sa.Text(), nullable=True))
    op.create_unique_constraint("uq_own_domains_provider_id", "own_domains", ["provider_id"])


def downgrade() -> None:
    if op.get_bind().scalar(sa.text("SELECT count(*) FROM own_domains")):
        raise RuntimeError("Disconnect all CNAMEs.dev domains before rollback.")
    op.drop_constraint("uq_own_domains_provider_id", "own_domains", type_="unique")
    op.drop_column("own_domains", "provider_id")
