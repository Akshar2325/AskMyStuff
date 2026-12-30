"""Create a demo account with the three sample files. For local testing only.

Run: uv run python -m app.seed
"""

import asyncio
import hashlib
import uuid

from sqlalchemy import select

from app import storage
from app.core.config import BACKEND_DIR
from app.core.security import hash_password
from app.db.models import Document, Job, User, Workspace
from app.db.session import SessionLocal, engine
from app.ingestion import worker
from app.ingestion.parse import EXTENSIONS

EMAIL = "demo@askmystuff.app"
PASSWORD = "demo-password"  # noqa: S105 (a public test login, only created when you run this)


async def main() -> None:
    async with SessionLocal() as db:
        if await db.scalar(select(User.id).where(User.email == EMAIL)):
            print(f"The demo account already exists: {EMAIL} / {PASSWORD}")
            return
        user = User(email=EMAIL, name="Demo", password_hash=hash_password(PASSWORD), onboarded=True)
        db.add(user)
        await db.flush()
        workspace = Workspace(owner_id=user.id, name="Personal")
        db.add(workspace)
        await db.flush()
        for path in sorted((BACKEND_DIR / "evals" / "samples").iterdir()):
            data, document_id = path.read_bytes(), uuid.uuid4()
            key = f"{workspace.id}/{document_id}{path.suffix}"
            await storage.save(key, data)
            document = Document(
                id=document_id,
                workspace_id=workspace.id,
                name=path.name,
                mime=EXTENSIONS[path.suffix],
                size=len(data),
                sha256=hashlib.sha256(data).hexdigest(),
                storage_path=key,
            )
            db.add(document)
            await db.flush()
            db.add(Job(document_id=document_id))
        await db.commit()
    while await worker.run_one():
        pass
    await engine.dispose()
    print(f"Demo account ready: {EMAIL} / {PASSWORD}")


if __name__ == "__main__":
    asyncio.run(main())
