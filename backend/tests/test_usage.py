"""What is left for today, and the owner's page with ratings."""

from app.core.config import get_settings


async def test_usage_counts_questions_and_files(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "daily_request_limit", 50)
    await client.upload("a.txt", b"Hello there.")
    await client.ask("hello")
    usage = (await client.get("/usage")).json()
    assert usage["questions"] == {"used": 1, "limit": 50}
    assert usage["files"]["used"] == 1 and usage["resets_at"].endswith("+00:00")


async def test_only_the_owner_sees_ratings_and_never_what_was_asked(make_client, monkeypatch):
    owner, someone = await make_client("owner@example.com"), await make_client()
    monkeypatch.setattr(get_settings(), "admin_emails", " Owner@Example.com, other@example.com ")
    answer = await someone.ask("hello my secret plan")
    rating = {"message_id": answer.final["messageId"], "rating": "down", "note": "Too short"}
    assert (await someone.post("/feedback", json=rating)).status_code == 204

    assert (await someone.get("/admin/feedback")).status_code == 404
    assert (await someone.get("/account")).json()["is_admin"] is False
    assert (await owner.get("/account")).json()["is_admin"] is True
    page = await owner.get("/admin/feedback")
    assert page.json()["models"][0] | {"latency_ms": 0} == {
        "model": "offline",
        "up": 0,
        "down": 1,
        "latency_ms": 0,
    }
    [shown] = page.json()["ratings"]
    assert shown["note"] == "Too short" and shown["rating"] == "down"
    assert "secret" not in page.text and answer.text not in page.text


async def test_nobody_can_take_the_address_of_the_owner(anonymous, monkeypatch):
    monkeypatch.setattr(get_settings(), "admin_emails", "owner@example.com")
    body = {"name": "X", "email": "OWNER@example.com", "password": "correct horse"}
    assert (await anonymous.post("/auth/sign-up", json=body)).status_code == 409
