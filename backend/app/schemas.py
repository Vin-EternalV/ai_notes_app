from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class NoteBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    content: str = Field(..., min_length=1)

    @field_validator("title", "content")
    @classmethod
    def strip_and_require_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank")
        return cleaned


class NoteCreate(NoteBase):
    pass


class NoteUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    content: Optional[str] = Field(default=None, min_length=1)
    summary: Optional[str] = None
    tags: Optional[list[str]] = None

    @field_validator("title", "content")
    @classmethod
    def strip_optional_non_empty(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank")
        return cleaned


class NoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    content: str
    summary: Optional[str] = None
    tags: Optional[list[str]] = None
    created_at: datetime
    updated_at: datetime


class AIApplyOptions(BaseModel):
    apply: bool = True


class DraftTextRequest(BaseModel):
    content: str = Field(..., min_length=1)


class TitleSuggestionResponse(BaseModel):
    suggested_title: str
    note: Optional[NoteResponse] = None


class TextTransformResponse(BaseModel):
    text: str
    note: NoteResponse


class AskNotesRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=1000)
    note_id: Optional[int] = Field(default=None, gt=0)


class NoteReference(BaseModel):
    id: int
    title: str


class AskNotesResponse(BaseModel):
    answer: str
    sources: list[NoteReference]


class QuizRequest(BaseModel):
    question_count: int = Field(..., description="Number of quiz questions", examples=[5, 10])

    @field_validator("question_count")
    @classmethod
    def validate_question_count(cls, value: int) -> int:
        if value not in (5, 10):
            raise ValueError("Question count must be 5 or 10")
        return value


class QuizQuestion(BaseModel):
    question: str
    choices: list[str] = Field(..., min_length=4, max_length=4)
    answer_index: int = Field(..., ge=0, le=3)
    explanation: str


class QuizResponse(BaseModel):
    note_id: int
    note_title: str
    questions: list[QuizQuestion]
