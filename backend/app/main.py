import asyncio
import contextlib
from collections.abc import AsyncIterator

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from starlette.routing import Route

from app import alerts
from app.api import (
    account_export,
    auth,
    chat,
    connections,
    documents,
    file_parts,
    google,
    made_files,
    mcp_auth,
    memories,
    own_domain,
    projects,
    security,
    shares,
    threads,
    two_step,
    usage,
    verify_email,
)
from app.api.deps import Db
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import event, install_request_logging, setup_logging
from app.db.session import engine
from app.domains import service as own_domains
from app.ingestion import worker
from app.mcp_server import endpoint
from app.two_step import notices


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    setup_logging()
    alerts.start()
    event("starting", ai_mode=get_settings().ai_mode)
    forever = (worker.run_forever, notices.send_forever, own_domains.tend_forever)
    loops = [asyncio.create_task(run()) for run in forever]
    async with endpoint.running():
        yield
    for loop in loops:
        loop.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await loop
    await chat.stop_active_turns()
    await chat.background_done()
    await notices.finished()
    await engine.dispose()
    alerts.stop()


app = FastAPI(title="AskMyStuff API", version="0.1.0", lifespan=lifespan)
install_error_handlers(app)
install_request_logging(app)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

v1 = APIRouter(prefix="/api/v1")


@v1.get("/health", tags=["health"])
async def health(db: Db) -> dict:
    await db.execute(text("SELECT 1"))
    return {"status": "ok", "ai_mode": get_settings().ai_mode}


for module in (
    auth,
    account_export,
    verify_email,
    google,
    two_step,
    security,
    documents,
    file_parts,
    projects,
    threads,
    shares,
    own_domain,
    chat,
    made_files,
    memories,
    usage,
    mcp_auth,
    connections,
):
    v1.include_router(module.router)
app.include_router(v1)
app.include_router(mcp_auth.metadata)
app.router.routes.append(Route("/mcp", endpoint.Endpoint()))
