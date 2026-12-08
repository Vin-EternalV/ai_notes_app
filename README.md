# Dockerized AI Notes App

A simple full-stack Notes application with local AI features powered by **React (Vite)**, **FastAPI (Python)**, **PostgreSQL**, and **Ollama (Qwen 2.5)**, fully containerized with Docker Compose.

## Architecture

All 4 services run on the Docker Compose network and communicate by **service name**:

- `frontend` (React + Vite served on `:3000`) -> calls `backend` via `http://localhost:8000` from the browser
- `backend` (FastAPI on `:8000`) -> connects to `db:5432` and `http://ollama:11434`
- `db` (PostgreSQL 16 on `:5432`) -> persisted in named volume `pgdata`
- `ollama` (Ollama runtime on `:11434`) -> runs `qwen2.5:1.5b` locally, persisted in named volume `ollama_data`

## Quick Start (One Command)

1. Copy the environment template if `.env` does not exist yet:
   ```bash
   cp .env.example .env
   ```
2. Start all containers:
   ```bash
   docker compose up --build
   ```
   On first startup, the `ollama` container automatically pulls `qwen2.5:1.5b` into the `ollama_data` volume (if not already present) so subsequent restarts do not re-download the model.

   You can also manually pull or test the model at any time:
   ```bash
   docker compose exec ollama ollama pull qwen2.5:1.5b
   docker compose exec ollama ollama run qwen2.5:1.5b "Summarize: Docker runs apps in containers."
   ```

3. Open the app:
   - **Frontend**: http://localhost:3000
   - **API Docs (Swagger)**: http://localhost:8000/docs
   - **Health Check**: http://localhost:8000/api/health

## Features

### Notes CRUD
- Create, list (newest first), view, edit, search, and delete notes (with confirmation prompt).
- Notes are stored in PostgreSQL (`notes` table) and persist across `docker compose down` and `docker compose up`.

### Local AI Features (Ollama + Qwen)
- **Summarize Note** (`POST /api/notes/{id}/summarize`): Generates and saves a 1–3 sentence summary.
- **Generate Tags** (`POST /api/notes/{id}/tags`): Generates and saves 3–5 keyword tags.
- **Suggest Title** (`POST /api/notes/{id}/title` and `POST /api/ai/suggest-title`): Suggests a concise title from note content.
- **Improve Writing** (`POST /api/notes/{id}/improve`): Fixes grammar and improves clarity with preview before applying.
- **Expand Note** (`POST /api/notes/{id}/expand`): Turns short bullet points into full sentences with preview before applying.
- **Ask Your Notes** (`POST /api/notes/ask`): Answers questions using your saved notes as context.

### Resilience
- If Ollama is stopped or the model is still downloading, `GET /api/health` reports the status and AI endpoints return a friendly message (`503 Service Unavailable`) while all CRUD features continue working normally.
