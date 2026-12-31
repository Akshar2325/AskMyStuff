"""rows of spreadsheets for exact totals, and the pictures inside files

Revision ID: 0012
Revises: 0011
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    uuid, jsonb = postgresql.UUID(as_uuid=True), postgresql.JSONB
    op.create_table(
        "table_parts",
        sa.Column("id", uuid, nullable=False),
        sa.Column("document_id", uuid, nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("sheet", sa.Text(), nullable=False),
        sa.Column("header", jsonb(none_as_null=True), nullable=True),
        sa.Column("first_row", sa.Integer(), nullable=False),
        sa.Column("last_row", sa.Integer(), nullable=False),
        sa.Column("rows", jsonb(), nullable=False),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name=op.f("fk_table_parts_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_table_parts")),
    )
    op.create_index(op.f("ix_table_parts_document_id"), "table_parts", ["document_id"])
    op.create_table(
        "figures",
        sa.Column("id", uuid, nullable=False),
        sa.Column("document_id", uuid, nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("page", sa.Integer(), nullable=True),
        sa.Column("caption", sa.Text(), nullable=True),
        sa.Column("around", sa.Text(), server_default="", nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("size", sa.Integer(), server_default="0", nullable=False),
        sa.Column("storage_path", sa.Text(), nullable=True),
        sa.Column("mermaid", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name=op.f("fk_figures_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_figures")),
    )
    op.create_index(op.f("ix_figures_document_id"), "figures", ["document_id"])
    for table in ("table_parts", "figures"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.add_column("chunks", sa.Column("figure", jsonb(none_as_null=True), nullable=True))


def downgrade() -> None:
    op.drop_column("chunks", "figure")
    op.drop_table("figures")
    op.drop_table("table_parts")
