import os
import uuid

import pytest

TEST_DB = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+asyncpg://askmystuff:askmystuff@localhost:5433/askmystuff_test",
)
# Set before the app is imported. Tests never use a real key, so they never use quota.
os.environ["DATABASE_URL"] = TEST_DB
os.environ["OFFLINE_WORD_DELAY"] = "0"

import httpx
from alembic import command
from alembic.config import Config
from sqlalchemy import text

from app.api import chat
from app.core import ratelimit
from app.core.config import BACKEND_DIR, get_settings
from app.db.session import engine
from app.ingestion import worker
from app.main import app
from app.two_step import notices

SAMPLES = BACKEND_DIR / "evals" / "samples"


@pytest.fixture(scope="session", autouse=True)
def schema():
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    command.downgrade(config, "base")
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
async def clean(tmp_path, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "storage_dir", tmp_path)
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "secret_key", "only for tests")
    ratelimit.reset()
    await chat.background_done()  # work left from the last test would still read these tables
    async with engine.begin() as db:
        await db.execute(text("TRUNCATE users, mcp_clients CASCADE"))
    yield


async def notices_sent() -> None:
    """What the loop of the API does by itself. Tests do not start it."""
    while await notices.send_one():
        pass


class Client(httpx.AsyncClient):
    """A signed-in browser, more or less."""

    async def upload(self, name: str, data: bytes, process: bool = True) -> httpx.Response:
        created = await self.post("/documents/upload-url", json={"name": name, "size": len(data)})
        if created.status_code != 201:
            return created
        put = await self.put_content(created, data)
        if put.status_code != 204:
            return put
        done = await self.post(f"/documents/{created.json()['document']['id']}/complete")
        if process:
            while await worker.run_one():
                pass
        return done

    async def put_content(self, created: httpx.Response, data: bytes) -> httpx.Response:
        return await self.put(f"http://test{created.json()['upload_url']}", content=data)

    async def upload_sample(self, name: str) -> str:
        response = await self.upload(name, (SAMPLES / name).read_bytes())
        assert response.status_code == 202, response.text
        return response.json()["id"]

    async def thread(self) -> str:
        return (await self.post("/threads", json={"title": "Test"})).json()["id"]

    async def ask(self, question: str, thread_id: str | None = None, **body) -> "Answer":
        thread_id = thread_id or await self.thread()
        response = await self.post("/chat", json={"thread_id": thread_id, "text": question, **body})
        assert response.status_code == 200, response.text
        return Answer(response.text, thread_id)


class Answer:
    def __init__(self, stream: str, thread_id: str):
        import json

        self.thread_id = thread_id
        lines = [
            x[6:] for x in stream.splitlines() if x.startswith("data: ") and x != "data: [DONE]"
        ]
        self.chunks = [json.loads(x) for x in lines]
        self.text = "".join(c["delta"] for c in self.chunks if c["type"] == "text-delta")
        self.tools = [c["toolName"] for c in self.chunks if c["type"] == "tool-input-available"]
        self.errors = [c["errorText"] for c in self.chunks if c["type"] == "error"]
        final = [c["data"] for c in self.chunks if c["type"] == "data-answer"]
        self.final = final[0] if final else None
        self.citations = self.final["citations"] if self.final else []


@pytest.fixture
async def make_client():
    clients = []

    async def make(email: str | None = None) -> Client:
        transport = httpx.ASGITransport(app=app)
        client = Client(transport=transport, base_url="http://test/api/v1")
        clients.append(client)
        response = await client.post(
            "/auth/sign-up",
            json={
                "name": "Test Person",
                "email": email or f"{uuid.uuid4().hex}@example.com",
                "password": "correct horse",
            },
        )
        assert response.status_code == 201, response.text
        return client

    yield make
    for client in clients:
        await client.aclose()


@pytest.fixture
async def client(make_client) -> Client:
    return await make_client()


@pytest.fixture
def anonymous() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1")
