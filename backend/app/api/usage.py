"""What someone has used today, and how answers are rated for the owner of the site."""

import datetime as dt

from fastapi import APIRouter
from sqlalchemy import Integer, cast, func, select

from app.api.deps import CurrentUser, Db
from app.core.config import get_settings
from app.core.errors import not_found
from app.db.models import Document, Feedback, Message, ToolCall, UsageDaily

router = APIRouter(tags=["usage"])

MAX_RATINGS = 100


@router.get("/usage")
async def get_usage(current: CurrentUser, db: Db) -> dict:
    settings = get_settings()
    today = dt.datetime.now(dt.UTC).date()
    used = await db.get(UsageDaily, (current.user.id, today))
    files = await db.scalar(
        select(func.count())
        .select_from(Document)
        .where(Document.workspace_id == current.workspace_id, Document.sha256.is_not(None))
    )
    midnight = dt.datetime.combine(today + dt.timedelta(days=1), dt.time(), dt.UTC)
    return {
        "questions": {"used": used.requests if used else 0, "limit": settings.daily_request_limit},
        "tokens": {"used": used.tokens if used else 0, "limit": settings.daily_token_limit},
        "files": {"used": files, "limit": settings.max_files},
        "resets_at": midnight.isoformat(),
    }


@router.get("/admin/feedback")
async def get_feedback(current: CurrentUser, db: Db) -> dict:
    """Ratings from everyone. Never a question, an answer or a file: those stay private."""
    if not get_settings().is_admin(current.user.email):
        raise not_found("Page")
    up = func.sum(cast(Feedback.rating == "up", Integer))
    models = await db.execute(
        select(Message.model, up, func.count(), func.avg(Message.latency_ms))
        .join(Message, Message.id == Feedback.message_id)
        .group_by(Message.model)
        .order_by(func.count().desc())
    )
    tools = (
        select(func.count())
        .where(ToolCall.message_id == Message.id)
        .correlate(Message)
        .scalar_subquery()
    )
    ratings = await db.execute(
        select(
            Feedback.rating,
            Feedback.note,
            Message.model,
            Message.latency_ms,
            Message.created_at,
            func.jsonb_array_length(Message.citations),
            tools,
        )
        .join(Message, Message.id == Feedback.message_id)
        .order_by(Message.created_at.desc())
        .limit(MAX_RATINGS)
    )
    return {
        "models": [
            {"model": model, "up": good, "down": count - good, "latency_ms": round(speed or 0)}
            for model, good, count, speed in models
        ],
        "ratings": [
            {
                "rating": rating,
                "note": note,
                "model": model,
                "latency_ms": latency,
                "created_at": created.isoformat(),
                "sources": sources,
                "steps": steps,
            }
            for rating, note, model, latency, created, sources, steps in ratings
        ],
    }
