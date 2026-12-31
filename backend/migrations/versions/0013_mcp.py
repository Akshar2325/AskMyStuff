"""apps and keys that may read files over MCP

Revision ID: 0013
Revises: 0012
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

TABLES = ("mcp_clients", "mcp_connections", "mcp_tokens", "mcp_codes")


def _belongs_to(table: str, column: str, owner: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [f"{owner}.id"], name=op.f(f"fk_{table}_{column}_{owner}"), ondelete="CASCADE"
    )


def upgrade() -> None:
    uid = postgresql.UUID(as_uuid=True)
    time = sa.DateTime(timezone=True)
    texts = sa.ARRAY(sa.Text())
    now = {"server_default": sa.text("now()"), "nullable": False}
    op.create_table(
        "mcp_clients",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("redirect_uris", texts, nullable=False),
        sa.Column("created_at", time, **now),
        sa.Column("used_at", time, nullable=True),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mcp_clients")),
    )
    op.create_table(
        "mcp_connections",
        sa.Column("id", uid, nullable=False),
        sa.Column("user_id", uid, nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("client_id", sa.Text(), nullable=True),
        sa.Column("place", sa.Text(), nullable=True),
        sa.Column("scopes", texts, nullable=False),
        sa.Column("secret_hash", sa.Text(), nullable=False),
        sa.Column("hint", sa.Text(), nullable=True),
        sa.Column("created_at", time, **now),
        sa.Column("last_used_at", time, nullable=True),
        sa.Column("expires_at", time, nullable=True),
        _belongs_to("mcp_connections", "user_id", "users"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mcp_connections")),
        sa.UniqueConstraint("secret_hash", name=op.f("uq_mcp_connections_secret_hash")),
    )
    op.create_index(op.f("ix_mcp_connections_user_id"), "mcp_connections", ["user_id"])
    op.create_table(
        "mcp_tokens",
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("connection_id", uid, nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("expires_at", time, nullable=False),
        sa.Column("used_at", time, nullable=True),
        _belongs_to("mcp_tokens", "connection_id", "mcp_connections"),
        sa.PrimaryKeyConstraint("token_hash", name=op.f("pk_mcp_tokens")),
    )
    op.create_index(op.f("ix_mcp_tokens_connection_id"), "mcp_tokens", ["connection_id"])
    op.create_table(
        "mcp_codes",
        sa.Column("code_hash", sa.Text(), nullable=False),
        sa.Column("user_id", uid, nullable=False),
        sa.Column("client_id", sa.Text(), nullable=False),
        sa.Column("client_name", sa.Text(), nullable=False),
        sa.Column("place", sa.Text(), nullable=False),
        sa.Column("redirect_uri", sa.Text(), nullable=False),
        sa.Column("challenge", sa.Text(), nullable=False),
        sa.Column("scopes", texts, nullable=False),
        sa.Column("expires_at", time, nullable=False),
        sa.Column("connection_id", uid, nullable=True),
        _belongs_to("mcp_codes", "user_id", "users"),
        _belongs_to("mcp_codes", "connection_id", "mcp_connections"),
        sa.PrimaryKeyConstraint("code_hash", name=op.f("pk_mcp_codes")),
    )
    op.create_index(op.f("ix_mcp_codes_user_id"), "mcp_codes", ["user_id"])
    op.create_index(op.f("ix_mcp_codes_connection_id"), "mcp_codes", ["connection_id"])
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
