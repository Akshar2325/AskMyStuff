import json
import logging
import re
import time
import uuid
from contextvars import ContextVar

from fastapi import FastAPI, Request

request_id: ContextVar[str] = ContextVar("request_id", default="-")
log = logging.getLogger("askmystuff")
_SHARE_TOKEN = re.compile(r"/shares/.+")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": self.formatTime(record),
            "level": record.levelname,
            "request_id": request_id.get(),
            "message": record.getMessage(),
            **getattr(record, "fields", {}),
        }
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def setup_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    log.handlers = [handler]
    log.setLevel(logging.INFO)
    log.propagate = False


def event(message: str, **fields) -> None:
    """Log a structured event. Never pass document text, questions or answers."""
    log.info(message, extra={"fields": fields})


def _loggable(path: str) -> str:
    """Whoever has the token of a shared chat can read it, so it stays out of the log."""
    return _SHARE_TOKEN.sub("/shares/…", path)


def install_request_logging(app: FastAPI) -> None:
    @app.middleware("http")
    async def log_request(request: Request, call_next):
        request_id.set(uuid.uuid4().hex[:12])
        started = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            where = {"method": request.method, "path": _loggable(request.url.path)}
            log.exception("request failed", extra={"fields": where})
            raise
        response.headers["X-Request-ID"] = request_id.get()
        if not request.url.path.endswith("/health"):
            event(
                "request",
                method=request.method,
                path=_loggable(request.url.path),
                status=response.status_code,
                ms=round((time.perf_counter() - started) * 1000),
            )
        return response
