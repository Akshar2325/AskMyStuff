"""google sign-in

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("users", "password_hash", nullable=True)
    op.add_column("users", sa.Column("google_id", sa.Text(), nullable=True))
    op.create_unique_constraint(op.f("uq_users_google_id"), "users", ["google_id"])


def downgrade() -> None:
    # People without a password cannot sign in to the older version.
    op.execute("DELETE FROM users WHERE password_hash IS NULL")
    op.drop_column("users", "google_id")
    op.alter_column("users", "password_hash", nullable=False)
