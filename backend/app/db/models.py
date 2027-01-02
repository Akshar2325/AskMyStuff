import datetime as dt
import uuid
from typing import ClassVar

from pgvector.sqlalchemy import HALFVEC
from sqlalchemy import (
    ARRAY,
    BigInteger,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    LargeBinary,
    MetaData,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

EMBED_DIM = 768


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map: ClassVar = {
        str: Text,
        dt.datetime: DateTime(timezone=True),
        uuid.UUID: UUID(as_uuid=True),
    }


def _pk():
    return mapped_column(primary_key=True, default=uuid.uuid4)


def _fk(target: str, index: bool = True, **kw):
    return mapped_column(ForeignKey(target, ondelete="CASCADE"), index=index, **kw)


def _now():
    return mapped_column(server_default=func.now())


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = _pk()
    email: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    password_hash: Mapped[str | None]  # empty for people who sign in with Google
    google_id: Mapped[str | None] = mapped_column(unique=True)
    memory_enabled: Mapped[bool] = mapped_column(server_default="true", default=True)
    # The AI may add a note by itself after an answer.
    memory_auto: Mapped[bool] = mapped_column(server_default="true", default=True)
    onboarded: Mapped[bool] = mapped_column(server_default="false", default=False)
    # When the person proved that the address is theirs. Empty for older accounts and for people who
    # were never asked because no email could be sent.
    email_verified_at: Mapped[dt.datetime | None]
    # True while a code is on its way and the account waits for it. See api/email_check.py.
    email_check_due: Mapped[bool] = mapped_column(server_default="false", default=False)
    created_at: Mapped[dt.datetime] = _now()


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    expires_at: Mapped[dt.datetime]
    # When this person last signed in or confirmed that it is them. Security settings ask for it.
    proved_at: Mapped[dt.datetime] = _now()


class PasswordReset(Base):
    __tablename__ = "password_resets"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    expires_at: Mapped[dt.datetime]
    # True only after a password (or Google) and a backup code: then saving also signs in.
    signs_in: Mapped[bool] = mapped_column(server_default="false", default=False)


class AuthenticatorApp(Base):
    """The app that shows six digits. A row exists only once a code from it has worked."""

    __tablename__ = "authenticator_apps"
    user_id: Mapped[uuid.UUID] = _fk("users.id", index=False, primary_key=True)
    secret: Mapped[str]  # encrypted with SECRET_KEY
    # The time step of the last accepted code, so no code works twice.
    last_step: Mapped[int] = mapped_column(BigInteger)
    # Codes tried since `wrong_since` without a right one. A day later the count starts again.
    wrong_codes: Mapped[int] = mapped_column(server_default="0", default=0)
    wrong_since: Mapped[dt.datetime | None]
    created_at: Mapped[dt.datetime] = _now()


class Passkey(Base):
    """The public half of a key that stays on the person's device."""

    __tablename__ = "passkeys"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    credential_id: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    public_key: Mapped[bytes] = mapped_column(LargeBinary)
    # Stays 0 for passkeys that are synced between devices.
    sign_count: Mapped[int] = mapped_column(BigInteger, server_default="0", default=0)
    transports: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}", default=list)
    name: Mapped[str]
    created_at: Mapped[dt.datetime] = _now()
    last_used_at: Mapped[dt.datetime | None]


class BackupCode(Base):
    """One unused backup code. Using it deletes the row."""

    __tablename__ = "backup_codes"
    user_id: Mapped[uuid.UUID] = _fk("users.id", index=False, primary_key=True)
    code_hash: Mapped[str] = mapped_column(primary_key=True)


class AuthChallenge(Base):
    """Something begun that must be finished soon, once: a second step, or the use of a passkey."""

    __tablename__ = "auth_challenges"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    purpose: Mapped[str]
    # Empty while nobody knows yet who is signing in with a passkey.
    user_id: Mapped[uuid.UUID | None] = _fk("users.id")
    tries: Mapped[int] = mapped_column(server_default="0", default=0)
    expires_at: Mapped[dt.datetime] = mapped_column(index=True)


class SecurityNotice(Base):
    """An email about a change, with the "This wasn't me" button that takes it back."""

    __tablename__ = "security_notices"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    change: Mapped[str]
    token_hash: Mapped[str | None] = mapped_column(unique=True)  # empty until the first try
    # The time of the change itself: both are written in one transaction, so now() is the same.
    changed_at: Mapped[dt.datetime] = _now()
    expires_at: Mapped[dt.datetime]
    sent_at: Mapped[dt.datetime | None]  # empty until the mail server took the email
    tries: Mapped[int] = mapped_column(server_default="0", default=0)
    next_try_at: Mapped[dt.datetime] = _now()


class EmailCheck(Base):
    """The one code and link that can verify an address now. A new email replaces them."""

    __tablename__ = "email_checks"
    user_id: Mapped[uuid.UUID] = _fk("users.id", index=False, primary_key=True)
    code_hash: Mapped[str]
    token_hash: Mapped[str] = mapped_column(unique=True)
    wrong_tries: Mapped[int] = mapped_column(server_default="0", default=0)
    sent_at: Mapped[dt.datetime]


class Workspace(Base):
    __tablename__ = "workspaces"
    id: Mapped[uuid.UUID] = _pk()
    owner_id: Mapped[uuid.UUID] = _fk("users.id")
    name: Mapped[str]


class Project(Base):
    """A folder with its own files. Its chats search those files and no others."""

    __tablename__ = "projects"
    id: Mapped[uuid.UUID] = _pk()
    workspace_id: Mapped[uuid.UUID] = _fk("workspaces.id")
    name: Mapped[str]
    created_at: Mapped[dt.datetime] = _now()


class Document(Base):
    __tablename__ = "documents"
    id: Mapped[uuid.UUID] = _pk()
    workspace_id: Mapped[uuid.UUID] = _fk("workspaces.id")
    # Files outlive their project.
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str]
    mime: Mapped[str]
    size: Mapped[int]
    sha256: Mapped[str | None]
    storage_path: Mapped[str]
    pages: Mapped[int | None]
    # False for DOCX, TXT, MD and tables: their "pages" are internal parts or rows, never shown as
    # page numbers.
    paged: Mapped[bool] = mapped_column(server_default="true", default=True)
    status: Mapped[str] = mapped_column(server_default="uploaded", default="uploaded")
    error: Mapped[str | None]
    summary: Mapped[str | None]
    # The text of scanned pages by page number, only until the file is ready.
    scans: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    created_at: Mapped[dt.datetime] = _now()


class Chunk(Base):
    __tablename__ = "chunks"
    __table_args__ = (
        Index(
            "ix_chunks_embedding",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "halfvec_cosine_ops"},
        ),
        Index("ix_chunks_tsv", "tsv", postgresql_using="gin"),
    )
    id: Mapped[uuid.UUID] = _pk()
    document_id: Mapped[uuid.UUID] = _fk("documents.id")
    workspace_id: Mapped[uuid.UUID] = _fk("workspaces.id")
    seq: Mapped[int]
    page_start: Mapped[int]
    page_end: Mapped[int]
    section: Mapped[str | None]
    content: Mapped[str]
    tsv: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('english', coalesce(section, '') || ' ' || content)", persisted=True),
    )
    embedding: Mapped[list[float]] = mapped_column(HALFVEC(EMBED_DIM))
    embed_model: Mapped[str]
    # Set when this is about a picture: its id, size and caption, as `figure_out` makes them.
    figure: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


class TablePart(Base):
    """Some rows of a spreadsheet as they were read, for totals over all of them."""

    __tablename__ = "table_parts"
    id: Mapped[uuid.UUID] = _pk()
    document_id: Mapped[uuid.UUID] = _fk("documents.id")
    seq: Mapped[int]
    sheet: Mapped[str]  # empty for CSV
    header: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))  # null above the header
    first_row: Mapped[int]
    last_row: Mapped[int]
    rows: Mapped[list] = mapped_column(JSONB)  # [number, [cell, ...]]. See ingestion/tables.py


class Figure(Base):
    """A picture or a diagram inside a file, or an uploaded photo."""

    __tablename__ = "figures"
    id: Mapped[uuid.UUID] = _pk()
    document_id: Mapped[uuid.UUID] = _fk("documents.id")
    seq: Mapped[int]
    page: Mapped[int | None]
    caption: Mapped[str | None]
    around: Mapped[str] = mapped_column(server_default="", default="")  # words near it
    # What an AI sees in it. Null until it was asked, and empty when there is nothing to say.
    description: Mapped[str | None]
    width: Mapped[int | None]
    height: Mapped[int | None]
    size: Mapped[int] = mapped_column(server_default="0", default=0)
    storage_path: Mapped[str | None]  # null for a diagram that is text
    mermaid: Mapped[str | None]


class DocTree(Base):
    __tablename__ = "doc_trees"
    document_id: Mapped[uuid.UUID] = _fk("documents.id", index=False, primary_key=True)
    tree: Mapped[list] = mapped_column(JSONB)


class Job(Base):
    __tablename__ = "jobs"
    id: Mapped[uuid.UUID] = _pk()
    document_id: Mapped[uuid.UUID] = _fk("documents.id")
    # "ingest" reads a file, "figures" takes out its pictures, "describe" asks an AI about them.
    type: Mapped[str] = mapped_column(server_default="ingest", default="ingest")
    status: Mapped[str] = mapped_column(server_default="queued", default="queued", index=True)
    attempts: Mapped[int] = mapped_column(server_default="0", default=0)
    run_after: Mapped[dt.datetime] = _now()
    error: Mapped[str | None]


class Thread(Base):
    __tablename__ = "threads"
    id: Mapped[uuid.UUID] = _pk()
    workspace_id: Mapped[uuid.UUID] = _fk("workspaces.id")
    project_id: Mapped[uuid.UUID | None] = _fk("projects.id")
    title: Mapped[str]
    summary: Mapped[str | None]
    # What the user picked. Empty means every file, or every file of the project.
    scope_document_ids: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(UUID(as_uuid=True)), server_default="{}", default=list
    )
    pinned: Mapped[bool] = mapped_column(server_default="false", default=False)
    updated_at: Mapped[dt.datetime] = _now()


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (UniqueConstraint("thread_id", "seq"),)
    id: Mapped[uuid.UUID] = _pk()
    thread_id: Mapped[uuid.UUID] = _fk("threads.id")
    seq: Mapped[int]
    role: Mapped[str]
    parts: Mapped[list] = mapped_column(JSONB)
    citations: Mapped[list] = mapped_column(JSONB, server_default="[]", default=list)
    model: Mapped[str | None]
    tokens_in: Mapped[int | None]
    tokens_out: Mapped[int | None]
    latency_ms: Mapped[int | None]
    created_at: Mapped[dt.datetime] = _now()


class MadeFile(Base):
    """A file the AI made in a chat, or several as one ZIP. Only its text is kept: app/making/."""

    __tablename__ = "made_files"
    id: Mapped[uuid.UUID] = _pk()
    thread_id: Mapped[uuid.UUID] = _fk("threads.id")
    name: Mapped[str]
    entries: Mapped[list] = mapped_column(JSONB)
    size: Mapped[int]
    created_at: Mapped[dt.datetime] = _now()


class ToolCall(Base):
    __tablename__ = "tool_calls"
    id: Mapped[uuid.UUID] = _pk()
    message_id: Mapped[uuid.UUID] = _fk("messages.id")
    name: Mapped[str]
    args: Mapped[dict] = mapped_column(JSONB)
    result_preview: Mapped[str]
    status: Mapped[str]
    duration_ms: Mapped[int]


class Memory(Base):
    __tablename__ = "memories"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    # "about" the person, or a short note of what was worked on ("work").
    kind: Mapped[str] = mapped_column(server_default="about", default="about")
    content: Mapped[str]
    # False once the person has written or edited it.
    by_ai: Mapped[bool] = mapped_column(server_default="false", default=False)
    # The chat a note of the AI is about. The note goes when the chat goes.
    thread_id: Mapped[uuid.UUID | None] = _fk("threads.id")
    embedding: Mapped[list[float]] = mapped_column(HALFVEC(EMBED_DIM))
    embed_model: Mapped[str]
    source_message_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL")
    )
    updated_at: Mapped[dt.datetime] = _now()


class UsageDaily(Base):
    __tablename__ = "usage_daily"
    user_id: Mapped[uuid.UUID] = _fk("users.id", index=False, primary_key=True)
    date: Mapped[dt.date] = mapped_column(primary_key=True)
    requests: Mapped[int] = mapped_column(server_default="0", default=0)
    tokens: Mapped[int] = mapped_column(BigInteger, server_default="0", default=0)


class Feedback(Base):
    __tablename__ = "feedback"
    message_id: Mapped[uuid.UUID] = _fk("messages.id", index=False, primary_key=True)
    rating: Mapped[str]
    note: Mapped[str | None]


class Share(Base):
    """A copy of a chat for everyone who has its link, until the owner turns the link off."""

    __tablename__ = "shares"
    # The key, because a chat has one link.
    thread_id: Mapped[uuid.UUID] = _fk("threads.id", index=False, primary_key=True)
    # Not scrambled like the other tokens: the owner has to see the link again.
    token: Mapped[str] = mapped_column(unique=True)
    title: Mapped[str]
    messages: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[dt.datetime] = _now()
    updated_at: Mapped[dt.datetime] = _now()  # when the copy was made


class OwnDomain(Base):
    """A domain that someone connected for their shared chats, as it is attached at the provider.

    The one table that outlives its owner: the domain must be taken off the provider, which may
    not answer at that moment. A row without an owner waits for that, and is never served.
    """

    __tablename__ = "own_domains"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), unique=True
    )
    name: Mapped[str] = mapped_column(unique=True)  # lower case, and ASCII ("xn--…")
    # waiting for DNS, securing (HTTPS is being set up), working, or broken after it once worked
    status: Mapped[str] = mapped_column(server_default="waiting", default="waiting")
    # What to add at the DNS provider: type, host, name, value, found
    records: Mapped[list] = mapped_column(JSONB, server_default="[]", default=list)
    # "hosted" for Custom Domain API, "caddy" for our own server. Counting these rows says how many
    # places are left, so a restart changes nothing about it.
    provider: Mapped[str] = mapped_column(server_default="hosted", default="hosted")
    provider_id: Mapped[str | None] = mapped_column(unique=True)
    # True while the TXT record is there. Only then Caddy may get a certificate.
    proven: Mapped[bool] = mapped_column(server_default="false", default=False)
    created_at: Mapped[dt.datetime] = _now()
    changed_at: Mapped[dt.datetime] = _now()  # when the status last changed
    checked_at: Mapped[dt.datetime] = _now()
    worked_at: Mapped[dt.datetime | None]  # the first time


class ShareName(Base):
    """A short name for a shared chat, on the domain of its owner."""

    __tablename__ = "share_names"
    __table_args__ = (UniqueConstraint("domain_id", "name"),)
    thread_id: Mapped[uuid.UUID] = _fk("shares.thread_id", index=False, primary_key=True)
    domain_id: Mapped[uuid.UUID] = _fk("own_domains.id", index=False)
    name: Mapped[str]


class ShareLook(Base):
    """How the shared chats of someone look on their own domain. Everyone with a link sees it."""

    __tablename__ = "share_looks"
    user_id: Mapped[uuid.UUID] = _fk("users.id", index=False, primary_key=True)
    name: Mapped[str | None]
    accent: Mapped[str] = mapped_column(server_default="yellow", default="yellow")
    # The random part of each picture's address, which is also its name in the storage.
    logo: Mapped[str | None] = mapped_column(unique=True)
    preview: Mapped[str | None] = mapped_column(unique=True)


class McpClient(Base):
    """An app that registered itself at the MCP server. The name is what the app calls itself."""

    __tablename__ = "mcp_clients"
    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
    redirect_uris: Mapped[list[str]] = mapped_column(ARRAY(Text))
    created_at: Mapped[dt.datetime] = _now()
    # Empty until someone allows it. Those are removed after a day.
    used_at: Mapped[dt.datetime | None]


class McpConnection(Base):
    """What may read someone's files over MCP: an app they allowed, or a key they made."""

    __tablename__ = "mcp_connections"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    kind: Mapped[str]  # "app" or "key"
    name: Mapped[str]
    client_id: Mapped[str | None]  # empty for a key
    place: Mapped[str | None]  # where the app was sent back to, such as claude.ai
    scopes: Mapped[list[str]] = mapped_column(ARRAY(Text))
    # Of the key, or of the part that all refresh tokens of the app share.
    secret_hash: Mapped[str] = mapped_column(unique=True)
    hint: Mapped[str | None]  # the last characters of a key, to tell keys apart
    created_at: Mapped[dt.datetime] = _now()
    last_used_at: Mapped[dt.datetime | None]
    expires_at: Mapped[dt.datetime | None]


class McpToken(Base):
    """An access or refresh token of a connected app."""

    __tablename__ = "mcp_tokens"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    connection_id: Mapped[uuid.UUID] = _fk("mcp_connections.id")
    kind: Mapped[str]  # "access" or "refresh"
    expires_at: Mapped[dt.datetime]
    # When a refresh token was exchanged. For a moment it still works, for an answer that got lost.
    used_at: Mapped[dt.datetime | None]


class McpCode(Base):
    """The code an app gets when someone allows it, and exchanges once for its tokens."""

    __tablename__ = "mcp_codes"
    code_hash: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[uuid.UUID] = _fk("users.id")
    client_id: Mapped[str]
    client_name: Mapped[str]
    place: Mapped[str]
    redirect_uri: Mapped[str]
    challenge: Mapped[str]
    scopes: Mapped[list[str]] = mapped_column(ARRAY(Text))
    expires_at: Mapped[dt.datetime]
    # Set by the first exchange, so a second one can end what the first one got.
    connection_id: Mapped[uuid.UUID | None] = _fk("mcp_connections.id")
