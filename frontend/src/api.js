const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");

async function request(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (response.status === 204) {
    return null;
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message =
      (data && (data.detail || data.message)) ||
      `Request failed with status ${response.status}`;
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }

  return data;
}

export const api = {
  getHealth: () => request("/api/health"),

  listNotes: (query = "") => {
    const suffix = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
    return request(`/api/notes${suffix}`);
  },

  getNote: (id) => request(`/api/notes/${id}`),

  createNote: (payload) =>
    request("/api/notes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateNote: (id, payload) =>
    request(`/api/notes/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteNote: (id) =>
    request(`/api/notes/${id}`, {
      method: "DELETE",
    }),

  summarizeNote: (id) =>
    request(`/api/notes/${id}/summarize`, {
      method: "POST",
    }),

  generateTags: (id) =>
    request(`/api/notes/${id}/tags`, {
      method: "POST",
    }),

  suggestTitle: (id, apply = true) =>
    request(`/api/notes/${id}/title`, {
      method: "POST",
      body: JSON.stringify({ apply }),
    }),

  suggestDraftTitle: (content) =>
    request("/api/ai/suggest-title", {
      method: "POST",
      body: JSON.stringify({ content }),
    }),

  improveWriting: (id, apply = false) =>
    request(`/api/notes/${id}/improve`, {
      method: "POST",
      body: JSON.stringify({ apply }),
    }),

  expandNote: (id, apply = false) =>
    request(`/api/notes/${id}/expand`, {
      method: "POST",
      body: JSON.stringify({ apply }),
    }),

  askNotes: (question, noteId = null) =>
    request("/api/notes/ask", {
      method: "POST",
      body: JSON.stringify({ question, ...(noteId ? { note_id: noteId } : {}) }),
    }),

  generateQuiz: (noteId, questionCount) =>
    request(`/api/notes/${noteId}/quiz`, {
      method: "POST",
      body: JSON.stringify({ question_count: questionCount }),
    }),
};
