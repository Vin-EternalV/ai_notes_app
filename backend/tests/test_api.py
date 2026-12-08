import asyncio
import os
from unittest.mock import AsyncMock, patch

import httpx
import pytest

os.environ["DATABASE_URL"] = "sqlite:///./test_notes.db"

from app.ai import AIServiceError, parse_tags  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def reset_database():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


async def _request(method: str, url: str, **kwargs) -> httpx.Response:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.request(method, url, **kwargs)


def request(method: str, url: str, **kwargs) -> httpx.Response:
    return asyncio.run(_request(method, url, **kwargs))


def test_crud_notes_lifecycle():
    r1 = request("POST", "/api/notes", json={"title": "First Note", "content": "Hello world"})
    assert r1.status_code == 201
    note1 = r1.json()

    r2 = request(
        "POST",
        "/api/notes",
        json={"title": "Second Note", "content": "Docker Compose guide"},
    )
    assert r2.status_code == 201
    note2 = r2.json()

    list_res = request("GET", "/api/notes")
    assert list_res.status_code == 200
    notes = list_res.json()
    assert len(notes) == 2
    assert notes[0]["id"] == note2["id"]
    assert notes[1]["id"] == note1["id"]

    get_res = request("GET", f"/api/notes/{note1['id']}")
    assert get_res.status_code == 200
    assert get_res.json()["title"] == "First Note"

    put_res = request(
        "PUT",
        f"/api/notes/{note1['id']}",
        json={"title": "Updated Note", "content": "Updated content"},
    )
    assert put_res.status_code == 200
    assert put_res.json()["title"] == "Updated Note"
    assert put_res.json()["content"] == "Updated content"

    del_res = request("DELETE", f"/api/notes/{note1['id']}")
    assert del_res.status_code == 204
    assert request("GET", f"/api/notes/{note1['id']}").status_code == 404


def test_health_endpoint_reports_db_and_ai_status():
    with patch(
        "app.ai.check_ai_health",
        new=AsyncMock(
            return_value={
                "reachable": True,
                "model": "qwen2.5:1.5b",
                "model_available": True,
                "status": "ok",
                "detail": "Model 'qwen2.5:1.5b' is ready",
            }
        ),
    ):
        res = request("GET", "/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["database"]["reachable"] is True
    assert data["ai"]["model_available"] is True


def test_ai_unavailable_returns_friendly_503_and_crud_still_works():
    note = request("POST", "/api/notes", json={"title": "Resilient", "content": "Works offline"}).json()

    with patch(
        "app.ai.summarize_note",
        new=AsyncMock(side_effect=AIServiceError("AI is currently unavailable.")),
    ):
        res = request("POST", f"/api/notes/{note['id']}/summarize")

    assert res.status_code == 503
    assert "unavailable" in res.json()["detail"].lower()
    assert request("GET", f"/api/notes/{note['id']}").status_code == 200


def test_ai_features_summarize_tags_title_and_ask():
    note = request(
        "POST",
        "/api/notes",
        json={"title": "Draft", "content": "Docker containers isolate apps with reproducible builds."},
    ).json()

    with patch("app.ai.summarize_note", new=AsyncMock(return_value="Containers isolate apps cleanly.")):
        sum_res = request("POST", f"/api/notes/{note['id']}/summarize")
    assert sum_res.status_code == 200
    assert sum_res.json()["summary"] == "Containers isolate apps cleanly."

    with patch("app.ai.generate_tags", new=AsyncMock(return_value=["docker", "containers", "devops"])):
        tag_res = request("POST", f"/api/notes/{note['id']}/tags")
    assert tag_res.status_code == 200
    assert tag_res.json()["tags"] == ["docker", "containers", "devops"]

    with patch("app.ai.suggest_title", new=AsyncMock(return_value="Docker Container Isolation")):
        title_res = request("POST", f"/api/notes/{note['id']}/title", json={"apply": True})
    assert title_res.status_code == 200
    assert title_res.json()["suggested_title"] == "Docker Container Isolation"
    assert title_res.json()["note"]["title"] == "Docker Container Isolation"

    with patch("app.ai.answer_question_from_notes", new=AsyncMock(return_value="They isolate apps.")):
        ask_res = request("POST", "/api/notes/ask", json={"question": "What do containers do?"})
    assert ask_res.status_code == 200
    assert ask_res.json()["answer"] == "They isolate apps."
    assert len(ask_res.json()["sources"]) == 1


def test_parse_tags_handles_messy_llm_output():
    raw = "Tags:\n- #Docker\n- Cloud Computing\n- fast_api, python, docker"
    assert parse_tags(raw) == ["docker", "cloud-computing", "fast_api", "python"]
