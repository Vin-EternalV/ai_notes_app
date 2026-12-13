import os
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import or_, text
from sqlalchemy.orm import Session

from app import ai, models, schemas
from app.database import get_db, init_db


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Dockerized AI Notes API",
    description="FastAPI + PostgreSQL + Ollama (Qwen) local AI notes service",
    version="1.0.0",
    lifespan=lifespan,
)

raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
allowed_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_note_or_404(note_id: int, db: Session) -> models.Note:
    note = db.query(models.Note).filter(models.Note.id == note_id).first()
    if not note:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Note with id {note_id} not found",
        )
    return note


@app.get("/api/health")
async def health_check(db: Session = Depends(get_db)):
    """Check connectivity to both PostgreSQL and the local Ollama AI runtime."""
    db_ok = False
    db_detail = "Database connected"
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:
        db_detail = f"Database error: {exc}"

    ai_status = await ai.check_ai_health()
    overall = "ok" if (db_ok and ai_status["reachable"] and ai_status["model_available"]) else "degraded"

    return {
        "status": overall,
        "database": {
            "reachable": db_ok,
            "status": "ok" if db_ok else "unavailable",
            "detail": db_detail,
        },
        "ai": ai_status,
    }


@app.get("/api/notes", response_model=list[schemas.NoteResponse])
def list_notes(
    q: Optional[str] = Query(default=None, description="Optional search query"),
    db: Session = Depends(get_db),
):
    """List all notes ordered newest first."""
    query = db.query(models.Note)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        query = query.filter(
            or_(
                models.Note.title.ilike(pattern),
                models.Note.content.ilike(pattern),
                models.Note.summary.ilike(pattern),
            )
        )
    return query.order_by(models.Note.created_at.desc(), models.Note.id.desc()).all()


@app.post(
    "/api/notes",
    response_model=schemas.NoteResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_note(payload: schemas.NoteCreate, db: Session = Depends(get_db)):
    """Create a new note."""
    note = models.Note(title=payload.title, content=payload.content)
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@app.get("/api/notes/{note_id}", response_model=schemas.NoteResponse)
def get_note(note_id: int, db: Session = Depends(get_db)):
    """Get a single note by ID."""
    return _get_note_or_404(note_id, db)


@app.put("/api/notes/{note_id}", response_model=schemas.NoteResponse)
def update_note(
    note_id: int,
    payload: schemas.NoteUpdate,
    db: Session = Depends(get_db),
):
    """Update an existing note."""
    note = _get_note_or_404(note_id, db)
    if payload.title is not None:
        note.title = payload.title
    if payload.content is not None:
        note.content = payload.content
    if payload.summary is not None:
        note.summary = payload.summary
    if payload.tags is not None:
        note.tags = payload.tags
    db.commit()
    db.refresh(note)
    return note


@app.delete("/api/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(note_id: int, db: Session = Depends(get_db)):
    """Delete a note by ID."""
    note = _get_note_or_404(note_id, db)
    db.delete(note)
    db.commit()
    return None


@app.post("/api/notes/{note_id}/summarize", response_model=schemas.NoteResponse)
async def summarize_note_endpoint(note_id: int, db: Session = Depends(get_db)):
    """Generate and save a 1-3 sentence AI summary for a note."""
    note = _get_note_or_404(note_id, db)
    try:
        summary = await ai.summarize_note(note.content)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    note.summary = summary
    db.commit()
    db.refresh(note)
    return note


@app.post("/api/notes/{note_id}/tags", response_model=schemas.NoteResponse)
async def generate_tags_endpoint(note_id: int, db: Session = Depends(get_db)):
    """Generate and save 3-5 AI keyword tags for a note."""
    note = _get_note_or_404(note_id, db)
    try:
        tags = await ai.generate_tags(note.title, note.content)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    note.tags = tags
    db.commit()
    db.refresh(note)
    return note


@app.post("/api/notes/{note_id}/title", response_model=schemas.TitleSuggestionResponse)
async def suggest_title_endpoint(
    note_id: int,
    options: Optional[schemas.AIApplyOptions] = None,
    db: Session = Depends(get_db),
):
    """Suggest a title for a note and optionally apply it immediately."""
    note = _get_note_or_404(note_id, db)
    try:
        suggested = await ai.suggest_title(note.content)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    should_apply = options.apply if options is not None else True
    if should_apply:
        note.title = suggested
        db.commit()
        db.refresh(note)

    return schemas.TitleSuggestionResponse(suggested_title=suggested, note=note)


@app.post("/api/ai/suggest-title", response_model=schemas.TitleSuggestionResponse)
async def suggest_draft_title_endpoint(payload: schemas.DraftTextRequest):
    """Suggest a title from draft content before a note is saved."""
    try:
        suggested = await ai.suggest_title(payload.content)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return schemas.TitleSuggestionResponse(suggested_title=suggested, note=None)


@app.post("/api/notes/{note_id}/improve", response_model=schemas.TextTransformResponse)
async def improve_note_endpoint(
    note_id: int,
    options: Optional[schemas.AIApplyOptions] = None,
    db: Session = Depends(get_db),
):
    """Improve grammar and clarity of a note using local AI."""
    note = _get_note_or_404(note_id, db)
    try:
        improved = await ai.improve_writing(note.content)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    should_apply = options.apply if options is not None else False
    if should_apply:
        note.content = improved
        db.commit()
        db.refresh(note)

    return schemas.TextTransformResponse(text=improved, note=note)


@app.post("/api/notes/{note_id}/expand", response_model=schemas.TextTransformResponse)
async def expand_note_endpoint(
    note_id: int,
    options: Optional[schemas.AIApplyOptions] = None,
    db: Session = Depends(get_db),
):
    """Expand short bullet points into full sentences using local AI."""
    note = _get_note_or_404(note_id, db)
    try:
        expanded = await ai.expand_note(note.content)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    should_apply = options.apply if options is not None else False
    if should_apply:
        note.content = expanded
        db.commit()
        db.refresh(note)

    return schemas.TextTransformResponse(text=expanded, note=note)


@app.post("/api/notes/ask", response_model=schemas.AskNotesResponse)
async def ask_notes_endpoint(
    payload: schemas.AskNotesRequest,
    db: Session = Depends(get_db),
):
    """Answer from the selected note, or from recent saved notes."""
    if payload.note_id is not None:
        notes = [
            db.query(models.Note).filter(models.Note.id == payload.note_id).first()
        ]
        if notes[0] is None:
            _get_note_or_404(payload.note_id, db)
    else:
        notes = (
            db.query(models.Note)
            .order_by(models.Note.updated_at.desc(), models.Note.id.desc())
            .limit(15)
            .all()
        )
    note_dicts = [{"id": n.id, "title": n.title, "content": n.content} for n in notes]
    try:
        answer = await ai.answer_question_from_notes(payload.question, note_dicts)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return schemas.AskNotesResponse(
        answer=answer,
        sources=[schemas.NoteReference(id=n.id, title=n.title) for n in notes],
    )


@app.post("/api/notes/{note_id}/quiz", response_model=schemas.QuizResponse)
async def generate_quiz_endpoint(
    note_id: int,
    payload: schemas.QuizRequest,
    db: Session = Depends(get_db),
):
    """Generate a quiz from this note only; quizzes are not saved to the note."""
    note = _get_note_or_404(note_id, db)
    try:
        questions = await ai.generate_quiz(note.title, note.content, payload.question_count)
    except ai.AIServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return schemas.QuizResponse(
        note_id=note.id,
        note_title=note.title,
        questions=questions,
    )
