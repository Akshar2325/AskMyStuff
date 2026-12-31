"""email verification

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "users",
        sa.Column("email_check_due", sa.Boolean(), server_default="false", nullable=False),
    )
    # Google has checked these addresses. Other accounts stay unverified and are never asked.
    op.execute("UPDATE users SET email_verified_at = now() WHERE google_id IS NOT NULL")
    op.create_table(
        "email_checks",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code_hash", sa.Text(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("wrong_tries", sa.Integer(), server_default="0", nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_email_checks_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_email_checks")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_email_checks_token_hash")),
    )
    op.execute("ALTER TABLE email_checks ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("email_checks")
    op.drop_column("users", "email_check_due")
    op.drop_column("users", "email_verified_at")
