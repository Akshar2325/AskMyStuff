"""the "This wasn't me" button, and wrong codes counted in the database

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    now = {"server_default": sa.text("now()"), "nullable": False}
    op.create_table(
        "security_notices",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("change", sa.Text(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=True),
        sa.Column("changed_at", sa.DateTime(timezone=True), **now),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tries", sa.Integer(), server_default="0", nullable=False),
        sa.Column("next_try_at", sa.DateTime(timezone=True), **now),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_security_notices_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_security_notices")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_security_notices_token_hash")),
    )
    op.create_index(op.f("ix_security_notices_user_id"), "security_notices", ["user_id"])
    op.execute("ALTER TABLE security_notices ENABLE ROW LEVEL SECURITY")
    op.add_column(
        "authenticator_apps",
        sa.Column("wrong_codes", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "authenticator_apps", sa.Column("wrong_since", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("authenticator_apps", "wrong_since")
    op.drop_column("authenticator_apps", "wrong_codes")
    op.drop_table("security_notices")
