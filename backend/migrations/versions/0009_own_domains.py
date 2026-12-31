"""shared chats on a domain of one's own

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    now = {"server_default": sa.text("now()"), "nullable": False}
    op.create_table(
        "own_domains",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="waiting", nullable=False),
        sa.Column("records", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("proof", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), **now),
        sa.Column("changed_at", sa.DateTime(timezone=True), **now),
        sa.Column("checked_at", sa.DateTime(timezone=True), **now),
        sa.Column("worked_at", sa.DateTime(timezone=True), nullable=True),
        # Not a cascade: the domain has to be taken off Vercel after its owner is gone.
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_own_domains_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_own_domains")),
        sa.UniqueConstraint("user_id", name=op.f("uq_own_domains_user_id")),
        sa.UniqueConstraint("name", name=op.f("uq_own_domains_name")),
    )
    op.create_table(
        "share_names",
        sa.Column("thread_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("domain_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["thread_id"],
            ["shares.thread_id"],
            name=op.f("fk_share_names_thread_id_shares"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["domain_id"],
            ["own_domains.id"],
            name=op.f("fk_share_names_domain_id_own_domains"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("thread_id", name=op.f("pk_share_names")),
        sa.UniqueConstraint("domain_id", "name", name=op.f("uq_share_names_domain_id")),
    )
    op.create_table(
        "share_looks",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("accent", sa.Text(), server_default="yellow", nullable=False),
        sa.Column("logo", sa.Text(), nullable=True),
        sa.Column("preview", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_share_looks_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_share_looks")),
        sa.UniqueConstraint("logo", name=op.f("uq_share_looks_logo")),
        sa.UniqueConstraint("preview", name=op.f("uq_share_looks_preview")),
    )
    for table in ("own_domains", "share_names", "share_looks"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("share_looks")
    op.drop_table("share_names")
    op.drop_table("own_domains")
