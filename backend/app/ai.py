import os
import re
from typing import Iterable

import httpx

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://ollama:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:1.5b")
AI_TIMEOUT_SECONDS = float(os.getenv("AI_TIMEOUT_SECONDS", "120"))


class AIServiceError(Exception):
    """Raised when the local AI runtime cannot complete a request."""


def _model_matches(installed_name: str, target_model: str) -> bool:
    if installed_name == target_model:
        return True
    if ":" not in target_model and installed_name.startswith(f"{target_model}:"):
        return True
    return False


async def check_ai_health() -> dict:
    """Report whether Ollama is reachable and the configured Qwen model is ready."""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f"{OLLAMA_URL}/api/tags")
            response.raise_for_status()
            payload = response.json()
    except (httpx.ConnectError, httpx.TimeoutException):
        return {
            "reachable": False,
            "model": OLLAMA_MODEL,
            "model_available": False,
            "status": "unavailable",
            "detail": "Ollama service is not reachable",
        }
    except Exception as exc:
        return {
            "reachable": False,
            "model": OLLAMA_MODEL,
            "model_available": False,
            "status": "unavailable",
            "detail": f"Error checking Ollama: {exc}",
        }

    models = [item.get("name", "") for item in payload.get("models", [])]
    model_available = any(_model_matches(name, OLLAMA_MODEL) for name in models)
    return {
        "reachable": True,
        "model": OLLAMA_MODEL,
        "model_available": model_available,
        "status": "ok" if model_available else "model_missing",
        "detail": (
            f"Model '{OLLAMA_MODEL}' is ready"
            if model_available
            else f"Ollama is online, waiting for model '{OLLAMA_MODEL}' to finish downloading"
        ),
    }


async def ask_ai(prompt: str, system: str | None = None) -> str:
    """Send a prompt to the local Ollama runtime and return the generated text."""
    body: dict = {
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
        "options": {
            "temperature": 0.3,
        },
    }
    if system:
        body["system"] = system

    try:
        async with httpx.AsyncClient(timeout=AI_TIMEOUT_SECONDS) as client:
            response = await client.post(f"{OLLAMA_URL}/api/generate", json=body)
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException as exc:
        raise AIServiceError(
            "AI is taking too long to respond right now. Please try again in a moment."
        ) from exc
    except httpx.ConnectError as exc:
        raise AIServiceError(
            "AI is currently unavailable. Please verify the Ollama container is running."
        ) from exc
    except httpx.HTTPStatusError as exc:
        status_code = exc.response.status_code
        if status_code == 404:
            raise AIServiceError(
                f"AI model '{OLLAMA_MODEL}' is not downloaded yet. Please wait for the pull to finish or run: docker compose exec ollama ollama pull {OLLAMA_MODEL}"
            ) from exc
        raise AIServiceError(
            f"AI service returned an error (HTTP {status_code}). Please try again."
        ) from exc
    except Exception as exc:
        raise AIServiceError("AI is currently unavailable.") from exc

    result = (data.get("response") or "").strip()
    if not result:
        raise AIServiceError("AI returned an empty response. Please try again.")
    return result


async def summarize_note(content: str) -> str:
    """Generate a concise 1-3 sentence summary of a note."""
    prompt = (
        "Summarize the following note in 1 to 3 clear, concise sentences. "
        "Return only the summary text with no preamble.\n\n"
        f"Note:\n{content}"
    )
    return await ask_ai(prompt, system="You are a concise note-taking assistant.")


async def suggest_title(content: str) -> str:
    """Generate a short, descriptive title for a note."""
    prompt = (
        "Suggest one short, clear title (3 to 7 words) for the following note. "
        "Return only the title text without quotes, labels, or markdown.\n\n"
        f"Note:\n{content}"
    )
    raw = await ask_ai(prompt, system="You generate concise, descriptive note titles.")
    first_line = raw.splitlines()[0].strip()
    cleaned = re.sub(r"^(title\s*:\s*)", "", first_line, flags=re.IGNORECASE).strip()
    cleaned = cleaned.strip("\"'`*_# ").rstrip(".")
    return cleaned[:255] or "Untitled Note"


def parse_tags(raw: str) -> list[str]:
    """Normalize LLM tag output into 3-5 clean lowercase keyword tags."""
    cleaned_raw = re.sub(r"^(tags?\s*:\s*)", "", raw.strip(), flags=re.IGNORECASE)
    parts = re.split(r"[,\n;]+", cleaned_raw)
    tags: list[str] = []
    seen: set[str] = set()
    for part in parts:
        token = re.sub(r"^[-*•\d.)\s#]+", "", part).strip().strip("\"'`")
        token = re.sub(r"\s+", "-", token.lower())
        token = re.sub(r"[^a-z0-9\-_]", "", token).strip("-")
        if token and token not in seen:
            seen.add(token)
            tags.append(token[:40])
        if len(tags) >= 5:
            break
    return tags


async def generate_tags(title: str, content: str) -> list[str]:
    """Suggest 3-5 keyword tags for a note."""
    prompt = (
        "Generate 3 to 5 short keyword tags for this note. "
        "Return ONLY a comma-separated list of lowercase tags, with no explanations.\n\n"
        f"Title: {title}\n"
        f"Content:\n{content}"
    )
    raw = await ask_ai(prompt, system="You extract concise keyword tags.")
    tags = parse_tags(raw)
    if not tags:
        raise AIServiceError("Could not extract tags from the AI response.")
    return tags


async def improve_writing(content: str) -> str:
    """Fix grammar and improve clarity while preserving original meaning."""
    prompt = (
        "Fix any grammar or spelling mistakes and make the following note clearer and easier to read, "
        "while preserving its original meaning and facts. Return only the improved note text.\n\n"
        f"Note:\n{content}"
    )
    return await ask_ai(prompt, system="You are an editor who improves clarity and grammar.")


async def expand_note(content: str) -> str:
    """Turn short bullet points or brief thoughts into full sentences."""
    prompt = (
        "Expand the following short note or bullet points into clear, well-structured full sentences "
        "without inventing unrelated facts. Return only the expanded note text.\n\n"
        f"Note:\n{content}"
    )
    return await ask_ai(prompt, system="You expand brief notes into clear prose.")


async def answer_question_from_notes(question: str, notes: Iterable[dict]) -> str:
    """Answer a question using only the user's saved notes as context."""
    context_blocks: list[str] = []
    for note in notes:
        snippet = note["content"][:1500]
        context_blocks.append(f"[Note #{note['id']}: {note['title']}]\n{snippet}")

    if not context_blocks:
        return "You do not have any saved notes yet. Create a note first so I can answer questions from it."

    context = "\n\n---\n\n".join(context_blocks[:15])
    prompt = (
        "Answer the user's question using ONLY the saved notes below. "
        "Mention the relevant note titles when helpful. If the answer is not in the notes, say so clearly.\n\n"
        f"Saved Notes:\n{context}\n\n"
        f"Question: {question}"
    )
    return await ask_ai(
        prompt,
        system="You answer questions strictly based on the user's saved notes.",
    )
