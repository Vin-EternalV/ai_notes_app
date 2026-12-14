import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Edit3,
  Expand,
  FileText,
  Loader2,
  MessageSquare,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { api } from "./api";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function MarkdownText({ children, className = "" }) {
  return (
    <div className={`markdown-body ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{String(children ?? "")}</ReactMarkdown>
    </div>
  );
}

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function App() {
  const [notes, setNotes] = useState([]);
  const [selectedNote, setSelectedNote] = useState(null);
  const [mode, setMode] = useState("view"); // "view" | "create" | "edit"
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [savingNote, setSavingNote] = useState(false);

  // Form state for create/edit
  const [formTitle, setFormTitle] = useState("");
  const [formContent, setFormContent] = useState("");

  // AI state
  const [aiAction, setAiAction] = useState(null); // string label while running
  const [aiPreview, setAiPreview] = useState(null); // { label, text }
  const [errorBanner, setErrorBanner] = useState("");

  // Health state
  const [health, setHealth] = useState(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  // Modals
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [askOpen, setAskOpen] = useState(false);
  const [askScope, setAskScope] = useState("current");
  const [askQuestion, setAskQuestion] = useState("");
  const [askResult, setAskResult] = useState(null);
  const [askingAi, setAskingAi] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizCount, setQuizCount] = useState(5);
  const [quiz, setQuiz] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [quizError, setQuizError] = useState("");

  const loadHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const data = await api.getHealth();
      setHealth(data);
    } catch {
      setHealth({
        status: "degraded",
        database: { reachable: false, status: "unavailable", detail: "Backend unreachable" },
        ai: { reachable: false, model_available: false, status: "unavailable", detail: "Backend unreachable" },
      });
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  const loadNotes = useCallback(async (query = "") => {
    setLoadingNotes(true);
    try {
      const data = await api.listNotes(query);
      setNotes(data);
      setSelectedNote((prev) => {
        if (!data.length) return null;
        if (!prev) return data[0];
        return data.find((n) => n.id === prev.id) || data[0];
      });
    } catch (err) {
      setErrorBanner(err.message || "Could not load notes.");
    } finally {
      setLoadingNotes(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
    loadNotes("");
  }, [loadHealth, loadNotes]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    loadNotes(searchQuery);
  };

  const openCreateForm = () => {
    setErrorBanner("");
    setAiPreview(null);
    setFormTitle("");
    setFormContent("");
    setMode("create");
  };

  const openEditForm = (note) => {
    setErrorBanner("");
    setAiPreview(null);
    setFormTitle(note.title);
    setFormContent(note.content);
    setMode("edit");
  };

  const selectNote = async (note) => {
    setErrorBanner("");
    setAiPreview(null);
    setMode("view");
    setSelectedNote(note);
    try {
      const fresh = await api.getNote(note.id);
      setSelectedNote(fresh);
    } catch {
      // Keep list copy if single fetch fails
    }
  };

  const handleSaveForm = async (e) => {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) {
      setErrorBanner("Both title and content are required.");
      return;
    }

    setSavingNote(true);
    setErrorBanner("");
    try {
      let saved;
      if (mode === "create") {
        saved = await api.createNote({
          title: formTitle.trim(),
          content: formContent.trim(),
        });
        setNotes((prev) => [saved, ...prev]);
      } else if (mode === "edit" && selectedNote) {
        saved = await api.updateNote(selectedNote.id, {
          title: formTitle.trim(),
          content: formContent.trim(),
        });
        setNotes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)));
      }
      setSelectedNote(saved);
      setMode("view");
    } catch (err) {
      setErrorBanner(err.message || "Failed to save note.");
    } finally {
      setSavingNote(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setErrorBanner("");
    try {
      await api.deleteNote(targetId);
      const remaining = notes.filter((n) => n.id !== targetId);
      setNotes(remaining);
      setSelectedNote(remaining[0] || null);
      setMode("view");
      setDeleteTarget(null);
    } catch (err) {
      setErrorBanner(err.message || "Failed to delete note.");
      setDeleteTarget(null);
    }
  };

  const updateNoteInState = (updated) => {
    setSelectedNote(updated);
    setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
  };

  const handleSummarize = async () => {
    if (!selectedNote) return;
    setErrorBanner("");
    setAiPreview(null);
    setAiAction("Summarizing note with Qwen...");
    try {
      const updated = await api.summarizeNote(selectedNote.id);
      updateNoteInState(updated);
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAiAction(null);
    }
  };

  const handleGenerateTags = async () => {
    if (!selectedNote) return;
    setErrorBanner("");
    setAiPreview(null);
    setAiAction("Generating tags with Qwen...");
    try {
      const updated = await api.generateTags(selectedNote.id);
      updateNoteInState(updated);
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAiAction(null);
    }
  };

  const handleSuggestTitleForNote = async () => {
    if (!selectedNote) return;
    setErrorBanner("");
    setAiPreview(null);
    setAiAction("Suggesting a better title with Qwen...");
    try {
      const data = await api.suggestTitle(selectedNote.id, true);
      if (data.note) {
        updateNoteInState(data.note);
      }
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAiAction(null);
    }
  };

  const handleSuggestDraftTitle = async () => {
    if (!formContent.trim()) {
      setErrorBanner("Write some note content first so AI can suggest a title.");
      return;
    }
    setErrorBanner("");
    setAiAction("Generating title suggestion...");
    try {
      const data = await api.suggestDraftTitle(formContent.trim());
      setFormTitle(data.suggested_title);
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAiAction(null);
    }
  };

  const handleImproveWriting = async () => {
    if (!selectedNote) return;
    setErrorBanner("");
    setAiPreview(null);
    setAiAction("Improving clarity and grammar with Qwen...");
    try {
      const data = await api.improveWriting(selectedNote.id, false);
      setAiPreview({ label: "Improved Writing Preview", text: data.text });
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAiAction(null);
    }
  };

  const handleExpandNote = async () => {
    if (!selectedNote) return;
    setErrorBanner("");
    setAiPreview(null);
    setAiAction("Expanding note with Qwen...");
    try {
      const data = await api.expandNote(selectedNote.id, false);
      setAiPreview({ label: "Expanded Note Preview", text: data.text });
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAiAction(null);
    }
  };

  const applyAiPreview = async () => {
    if (!selectedNote || !aiPreview) return;
    setErrorBanner("");
    try {
      const updated = await api.updateNote(selectedNote.id, {
        content: aiPreview.text,
      });
      updateNoteInState(updated);
      setAiPreview(null);
    } catch (err) {
      setErrorBanner(err.message || "Could not apply AI suggestion.");
    }
  };

  const handleAskNotes = async (e) => {
    e.preventDefault();
    if (!askQuestion.trim()) return;
    setAskingAi(true);
    setAskResult(null);
    setErrorBanner("");
    try {
      const noteId = askScope === "current" ? selectedNote?.id : null;
      const res = await api.askNotes(askQuestion.trim(), noteId);
      setAskResult(res);
    } catch (err) {
      setErrorBanner(err.message || "AI is currently unavailable.");
    } finally {
      setAskingAi(false);
    }
  };

  const handleGenerateQuiz = async (e) => {
    e.preventDefault();
    if (!selectedNote) return;
    setGeneratingQuiz(true);
    setQuizError("");
    setQuiz(null);
    setQuizAnswers({});
    setQuizSubmitted(false);
    try {
      const result = await api.generateQuiz(selectedNote.id, quizCount);
      setQuiz(result);
    } catch (err) {
      setQuizError(err.message || "Could not generate a quiz from this note.");
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const dbStatusClass = health?.database?.reachable ? "ok" : "err";
  const aiStatusClass =
    health?.ai?.reachable && health?.ai?.model_available
      ? "ok"
      : health?.ai?.reachable
        ? "warn"
        : "err";
  const aiStatusLabel =
    health?.ai?.reachable && health?.ai?.model_available
      ? `AI: ${health.ai.model}`
      : health?.ai?.reachable
        ? `Pulling ${health.ai.model || "model"}...`
        : "AI: Offline";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <FileText size={20} />
          </div>
          <div>
            <h1>AI Notes</h1>
            <div className="brand-sub">Dockerized React + FastAPI + PostgreSQL + Qwen (Ollama)</div>
          </div>
        </div>

        <div className="topbar-right">
          <div className="health-group">
            <span className={`status-pill ${dbStatusClass}`} title={health?.database?.detail || ""}>
              <span className="dot" />
              {health?.database?.reachable ? "DB: Connected" : "DB: Offline"}
            </span>
            <span className={`status-pill ${aiStatusClass}`} title={health?.ai?.detail || ""}>
              <span className="dot" />
              {aiStatusLabel}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={loadHealth}
              disabled={checkingHealth}
              title="Refresh service health"
            >
              <RefreshCw size={14} className={checkingHealth ? "spin" : ""} />
            </button>
          </div>

          <button
            type="button"
            className="btn btn-ai"
            onClick={() => {
              setAskScope(selectedNote ? "current" : "all");
              setAskOpen(true);
              setErrorBanner("");
            }}
          >
            <MessageSquare size={16} />
            Ask Your Notes
          </button>

          <button
            type="button"
            className="btn btn-ai"
            disabled={!selectedNote}
            onClick={() => {
              setQuiz(null);
              setQuizAnswers({});
              setQuizSubmitted(false);
              setQuizError("");
              setQuizOpen(true);
            }}
            title={selectedNote ? `Generate a quiz from ${selectedNote.title}` : "Select a note first"}
          >
            <ListChecks size={16} />
            Generate Quiz
          </button>

          <button type="button" className="btn btn-primary" onClick={openCreateForm}>
            <Plus size={16} />
            New Note
          </button>
        </div>
      </header>

      <main className="workspace">
        <aside className="sidebar">
          <form className="search-box" onSubmit={handleSearchSubmit}>
            <Search size={16} color="#66635b" />
            <input
              type="search"
              placeholder="Search notes..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value === "") {
                  loadNotes("");
                }
              }}
            />
          </form>

          <div className="notes-list">
            {loadingNotes ? (
              <div className="sidebar-empty">Loading notes...</div>
            ) : notes.length === 0 ? (
              <div className="sidebar-empty">
                No notes yet. Click <strong>New Note</strong> to create one.
              </div>
            ) : (
              notes.map((note) => {
                const isActive = selectedNote?.id === note.id && mode === "view";
                return (
                  <button
                    key={note.id}
                    type="button"
                    className={`note-card ${isActive ? "active" : ""}`}
                    onClick={() => selectNote(note)}
                  >
                    <div className="note-card-title">{note.title}</div>
                    <div className="note-card-snippet">{note.content}</div>
                    {note.tags && note.tags.length > 0 && (
                      <div className="mini-tags">
                        {note.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="tag-chip">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="note-card-meta">
                      <span>{formatDate(note.created_at)}</span>
                      {note.summary && <span>Summarized</span>}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="main-pane">
          {errorBanner && (
            <div className="alert alert-error" role="alert">
              <span>{errorBanner}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setErrorBanner("")}
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {aiAction && (
            <div className="alert alert-ai-loading" role="status">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Loader2 size={16} className="spin" />
                <span>{aiAction}</span>
              </div>
            </div>
          )}

          {(mode === "create" || mode === "edit") && (
            <form onSubmit={handleSaveForm}>
              <div className="note-header">
                <div>
                  <h2 className="note-title">
                    {mode === "create" ? "Create a New Note" : "Edit Note"}
                  </h2>
                  <div className="note-dates">
                    Saved directly to PostgreSQL — works even if AI is offline.
                  </div>
                </div>
              </div>

              <div className="form-group">
                <div className="form-label-row">
                  <label className="form-label" htmlFor="note-title-input">
                    Title
                  </label>
                  <button
                    type="button"
                    className="btn btn-ai btn-sm"
                    onClick={handleSuggestDraftTitle}
                    disabled={Boolean(aiAction)}
                  >
                    <Wand2 size={14} />
                    AI Suggest Title
                  </button>
                </div>
                <input
                  id="note-title-input"
                  className="form-input"
                  type="text"
                  maxLength={255}
                  placeholder="Enter a note title..."
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <div className="form-label-row">
                  <label className="form-label" htmlFor="note-content-input">
                    Content
                  </label>
                </div>
                <textarea
                  id="note-content-input"
                  className="form-textarea"
                  placeholder="Write your note, bullet points, or meeting thoughts..."
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  required
                />
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingNote}>
                  {savingNote ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
                  {mode === "create" ? "Create Note" : "Save Changes"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setMode("view");
                    setErrorBanner("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {mode === "view" && !selectedNote && (
            <div className="empty-pane">
              <Sparkles size={36} color="#6d28d9" />
              <h2>No Note Selected</h2>
              <p>Create your first note to test CRUD persistence and local Qwen AI features.</p>
              <button type="button" className="btn btn-primary" onClick={openCreateForm}>
                <Plus size={16} />
                Create First Note
              </button>
            </div>
          )}

          {mode === "view" && selectedNote && (
            <div>
              <div className="note-header">
                <div>
                  <h2 className="note-title">{selectedNote.title}</h2>
                  <div className="note-dates">
                    Created {formatDate(selectedNote.created_at)} · Updated{" "}
                    {formatDate(selectedNote.updated_at)}
                  </div>
                </div>
                <div className="note-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => openEditForm(selectedNote)}
                  >
                    <Edit3 size={15} />
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => setDeleteTarget(selectedNote)}
                  >
                    <Trash2 size={15} />
                    Delete
                  </button>
                </div>
              </div>

              <div className="ai-toolbar">
                <span className="ai-toolbar-label">
                  <Sparkles size={14} />
                  Local AI
                </span>
                <button
                  type="button"
                  className="btn btn-ai btn-sm"
                  onClick={handleSummarize}
                  disabled={Boolean(aiAction)}
                >
                  <Sparkles size={14} />
                  Summarize
                </button>
                <button
                  type="button"
                  className="btn btn-ai btn-sm"
                  onClick={handleGenerateTags}
                  disabled={Boolean(aiAction)}
                >
                  <Tag size={14} />
                  Generate Tags
                </button>
                <button
                  type="button"
                  className="btn btn-ai btn-sm"
                  onClick={handleSuggestTitleForNote}
                  disabled={Boolean(aiAction)}
                >
                  <Wand2 size={14} />
                  Suggest Title
                </button>
                <button
                  type="button"
                  className="btn btn-ai btn-sm"
                  onClick={handleImproveWriting}
                  disabled={Boolean(aiAction)}
                >
                  <Edit3 size={14} />
                  Improve Writing
                </button>
                <button
                  type="button"
                  className="btn btn-ai btn-sm"
                  onClick={handleExpandNote}
                  disabled={Boolean(aiAction)}
                >
                  <Expand size={14} />
                  Expand Note
                </button>
              </div>

              {aiPreview && (
                <div className="alert alert-preview">
                  <strong>{aiPreview.label}</strong>
                  <MarkdownText className="preview-text">{aiPreview.text}</MarkdownText>
                  <div className="preview-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={applyAiPreview}>
                      <Check size={14} />
                      Apply to Note
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setAiPreview(null)}>
                      Discard
                    </button>
                  </div>
                </div>
              )}

              {selectedNote.summary && (
                <div className="summary-box">
                  <div className="summary-box-title">
                    <Sparkles size={13} />
                    AI Summary
                  </div>
                  <MarkdownText>{selectedNote.summary}</MarkdownText>
                </div>
              )}

              {selectedNote.tags && selectedNote.tags.length > 0 && (
                <div className="tags-row">
                  {selectedNote.tags.map((tag) => (
                    <span key={tag} className="tag-chip">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              <MarkdownText className="note-content">{selectedNote.content}</MarkdownText>
            </div>
          )}
        </section>
      </main>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3>Delete Note?</h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDeleteTarget(null)}
              >
                <X size={15} />
              </button>
            </div>
            <p>
              Are you sure you want to delete <strong>{deleteTarget.title}</strong>? This action
              cannot be undone.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger-solid" onClick={confirmDelete}>
                Delete Note
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ask Your Notes Modal */}
      {askOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3>Ask Your Notes (Qwen Local AI)</h3>
              <button type="button" className="btn btn-sm" onClick={() => setAskOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <form onSubmit={handleAskNotes}>
              <div className="form-group">
                <label className="form-label" htmlFor="ask-scope">Search in</label>
                <select
                  id="ask-scope"
                  className="form-input"
                  value={askScope}
                  onChange={(e) => setAskScope(e.target.value)}
                >
                  <option value="current" disabled={!selectedNote}>
                    {selectedNote ? `Current note: ${selectedNote.title}` : "Current note (none selected)"}
                  </option>
                  <option value="all">All saved notes</option>
                </select>
              </div>
              <div className="form-group">
                <input
                  className="form-input"
                  type="text"
                  placeholder={
                    askScope === "current" && selectedNote
                      ? `Ask about ${selectedNote.title}...`
                      : "Ask a question across your saved notes..."
                  }
                  value={askQuestion}
                  onChange={(e) => setAskQuestion(e.target.value)}
                  required
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn btn-ai" disabled={askingAi}>
                  {askingAi ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                  {askingAi ? "Thinking..." : "Ask Qwen"}
                </button>
              </div>
            </form>

            {askResult && (
              <div className="ask-answer">
                <MarkdownText>{askResult.answer}</MarkdownText>
                {askResult.sources?.length > 0 && (
                  <div className="source-chips">
                    {askResult.sources.map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        className="tag-chip"
                        style={{ cursor: "pointer" }}
                        onClick={() => {
                          const target = notes.find((n) => n.id === src.id);
                          if (target) {
                            selectNote(target);
                            setAskOpen(false);
                          }
                        }}
                      >
                        {src.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {quizOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="quiz-title">
          <div className="modal quiz-modal">
            <div className="modal-header">
              <div>
                <h3 id="quiz-title">Quiz from this note</h3>
                <div className="note-dates">{selectedNote?.title || "Current note"} · Local AI</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setQuizOpen(false)} aria-label="Close quiz">
                <X size={15} />
              </button>
            </div>

            {!quiz && (
              <form onSubmit={handleGenerateQuiz}>
                <div className="form-group">
                  <label className="form-label" htmlFor="quiz-count">Number of questions</label>
                  <select
                    id="quiz-count"
                    className="form-input"
                    value={quizCount}
                    onChange={(e) => setQuizCount(Number(e.target.value))}
                  >
                    <option value={5}>5 questions</option>
                    <option value={10}>10 questions</option>
                  </select>
                </div>
                {quizError && <div className="alert alert-error" role="alert">{quizError}</div>}
                <div className="form-actions">
                  <button type="submit" className="btn btn-ai" disabled={generatingQuiz || !selectedNote}>
                    {generatingQuiz ? <Loader2 size={15} className="spin" /> : <ListChecks size={15} />}
                    {generatingQuiz ? "Generating quiz..." : "Generate questions"}
                  </button>
                </div>
              </form>
            )}

            {quiz && (
              <>
                <div className="quiz-questions">
                  {quiz.questions.map((item, questionIndex) => (
                    <fieldset className="quiz-question" key={`${questionIndex}-${item.question}`}>
                      <legend>{questionIndex + 1}. {item.question}</legend>
                      {item.choices.map((choice, choiceIndex) => {
                        const isCorrect = quizSubmitted && choiceIndex === item.answer_index;
                        const isWrongAnswer = quizSubmitted && quizAnswers[questionIndex] === choiceIndex && !isCorrect;
                        return (
                          <label
                            className={`quiz-choice${isCorrect ? " correct" : ""}${isWrongAnswer ? " incorrect" : ""}`}
                            key={`${choiceIndex}-${choice}`}
                          >
                            <input
                              type="radio"
                              name={`quiz-question-${questionIndex}`}
                              value={choiceIndex}
                              checked={quizAnswers[questionIndex] === choiceIndex}
                              disabled={quizSubmitted}
                              onChange={() => setQuizAnswers((previous) => ({ ...previous, [questionIndex]: choiceIndex }))}
                            />
                            <span>{choice}</span>
                          </label>
                        );
                      })}
                      {quizSubmitted && <MarkdownText className="quiz-explanation">{item.explanation}</MarkdownText>}
                    </fieldset>
                  ))}
                </div>
                {quizSubmitted ? (
                  <div className="quiz-result" role="status">
                    Score: {quiz.questions.reduce((score, item, index) => score + (quizAnswers[index] === item.answer_index ? 1 : 0), 0)} / {quiz.questions.length}
                  </div>
                ) : (
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={Object.keys(quizAnswers).length !== quiz.questions.length}
                      onClick={() => setQuizSubmitted(true)}
                    >
                      Check answers
                    </button>
                  </div>
                )}
                {quizSubmitted && (
                  <div className="form-actions" style={{ marginTop: 12 }}>
                    <button type="button" className="btn btn-ai" onClick={() => { setQuiz(null); setQuizAnswers({}); setQuizSubmitted(false); }}>
                      Generate another quiz
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
