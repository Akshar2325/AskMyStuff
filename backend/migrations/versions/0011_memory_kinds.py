"""memory: two kinds of lines, who wrote each one, and a switch for automatic notes

Revision ID: 0011
Revises: 0010
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("memory_auto", sa.Boolean(), server_default="true", nullable=False)
    )
    op.add_column("memories", sa.Column("kind", sa.Text(), server_default="about", nullable=False))
    op.add_column(
        "memories", sa.Column("by_ai", sa.Boolean(), server_default="false", nullable=False)
    )
    # What came from a chat so far was written by the AI. The rest was typed on the Memory page.
    op.execute("UPDATE memories SET by_ai = true WHERE source_message_id IS NOT NULL")
    op.add_column("memories", sa.Column("thread_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_index(op.f("ix_memories_thread_id"), "memories", ["thread_id"])
    op.create_foreign_key(
        op.f("fk_memories_thread_id_threads"),
        "memories",
        "threads",
        ["thread_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_column("memories", "thread_id")
    op.drop_column("memories", "by_ai")
    op.drop_column("memories", "kind")
    op.drop_column("users", "memory_auto")
