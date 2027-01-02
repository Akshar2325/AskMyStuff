"""Measure answers, citations and refusals on the sample documents.

Run: uv run python -m evals.run [questions file]
questions.json was used to tune the offline model. questions_heldout.json was not.
Uses whatever model .env sets up. With a Gemini key this spends quota: one chat turn per question.
"""

import asyncio
import json
import sys
import uuid
from pathlib import Path

import httpx

from app.agent.grounding import REFUSAL
from app.agent.model_order import CHAT
from app.api import chat
from app.core.config import get_settings
from app.ingestion import worker
from app.main import app

HERE = Path(__file__).parent


async def ask(client: httpx.AsyncClient, question: str) -> tuple[str, list[dict]]:
    thread = (await client.post("/threads", json={"title": question})).json()
    response = await client.post("/chat", json={"thread_id": thread["id"], "text": question})
    response.raise_for_status()
    chunks = [
        json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: {")
    ]
    if errors := [c["errorText"] for c in chunks if c["type"] == "error"]:
        raise SystemExit(f"Stopped: {errors[0]}")
    text = "".join(c["delta"] for c in chunks if c["type"] == "text-delta")
    return text, next(c["data"]["citations"] for c in chunks if c["type"] == "data-answer")


async def main() -> None:
    settings = get_settings()
    settings.daily_request_limit = settings.chat_per_minute = 10_000
    settings.offline_word_delay = 0
    transport = httpx.ASGITransport(app=app)
    totals = {"correct answers": [], "right citation": [], "correct refusals": []}
    async with httpx.AsyncClient(
        transport=transport, base_url="http://eval/api/v1", timeout=120
    ) as client:
        login = {
            "name": "Eval",
            "email": f"{uuid.uuid4().hex}@example.com",
            "password": "eval-password",
        }
        (await client.post("/auth/sign-up", json=login)).raise_for_status()
        try:
            for path in sorted((HERE / "samples").iterdir()):
                data = path.read_bytes()
                made = await client.post(
                    "/documents/upload-url", json={"name": path.name, "size": len(data)}
                )
                await client.put(f"http://eval{made.json()['upload_url']}", content=data)
                await client.post(f"/documents/{made.json()['document']['id']}/complete")
            while await worker.run_one():
                pass
            for item in json.loads(
                (HERE / (sys.argv[1] if len(sys.argv) > 1 else "questions.json")).read_text()
            ):
                text, citations = await ask(client, item["q"])
                if item["file"] is None:
                    ok = text.startswith(REFUSAL)
                    totals["correct refusals"].append(ok)
                else:
                    ok = any(e.lower() in text.lower() for e in item["expect"])
                    cited = any(
                        c["document_name"] == item["file"]
                        and any(e.lower() in " ".join(c["quotes"]).lower() for e in item["expect"])
                        for c in citations
                    )
                    totals["correct answers"].append(ok)
                    totals["right citation"].append(cited)
                    ok = ok and cited
                if not ok:
                    print(f"MISS  {item['q']}\n      {text[:160]!r}")
        finally:
            await chat.background_done()
            await client.request("DELETE", "/account", json={"password": login["password"]})
    print(f"\nModel: {CHAT[0] if settings.gemini_api_key else 'offline'}")
    for name, results in totals.items():
        print(f"{name:18} {sum(results)}/{len(results)}  {sum(results) / len(results):.0%}")


if __name__ == "__main__":
    asyncio.run(main())
