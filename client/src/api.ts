import { Project, SourceCitation, ConfidenceSignal, Conversation, ServerMessage, ProjectSource, UserProfile } from './types.js';

const API_BASE = '/api';

export function getApiKey(): string {
  return sessionStorage.getItem('cortex_api_key') || sessionStorage.getItem('cortex_demo_key') || '';
}

export function saveApiKey(key: string): void {
  sessionStorage.removeItem('cortex_api_key');
  sessionStorage.removeItem('cortex_demo_key');
  if (key.startsWith('ctx_')) {
    sessionStorage.setItem('cortex_api_key', key);
  } else {
    sessionStorage.setItem('cortex_demo_key', key);
  }
}

function getHeaders(customHeaders: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...customHeaders };
  const key = getApiKey();
  if (key) {
    if (key.startsWith('ctx_')) {
      headers['x-api-key'] = key;
      headers['Authorization'] = `Bearer ${key}`;
    } else {
      headers['x-demo-access-key'] = key;
    }
  }
  return headers;
}

// ============================================================
// Auth API
// ============================================================

export async function registerUser(email: string, name?: string): Promise<UserProfile> {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, name }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to register');
  }
  const data = await res.json();
  if (data.user?.apiKey) {
    saveApiKey(data.user.apiKey);
  }
  return data.user;
}

export async function fetchCurrentUser(): Promise<UserProfile | null> {
  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: getHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.user || null;
  } catch {
    return null;
  }
}

// ============================================================
// Projects API
// ============================================================

export async function fetchProjects(): Promise<Project[]> {
  const res = await fetch(`${API_BASE}/projects`, {
    headers: getHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to fetch projects: ${res.statusText}`);
  }
  const data = await res.json();
  return data.projects || [];
}

export async function createProjectWithFile(
  name: string,
  file: File,
  autoSync: boolean = false
): Promise<{ projectId: string; chunkCount: number }> {
  const formData = new FormData();
  formData.append('name', name);
  formData.append('sourceType', 'file');
  formData.append('file', file);
  formData.append('autoSync', String(autoSync));

  const res = await fetch(`${API_BASE}/projects`, {
    method: 'POST',
    headers: getHeaders(),
    body: formData,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Upload failed: ${res.statusText}`);
  }

  return res.json();
}

export async function createProjectWithUrl(
  name: string,
  sourceType: 'url' | 'github',
  sourceUrl: string,
  autoSync: boolean = false
): Promise<{ projectId: string; chunkCount: number }> {
  const res = await fetch(`${API_BASE}/projects`, {
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      name,
      sourceType,
      sourceUrl,
      autoSync,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Ingestion failed: ${res.statusText}`);
  }

  return res.json();
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/projects/${id}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to delete project: ${res.statusText}`);
  }
}

// ============================================================
// Multi-Source Management API
// ============================================================

export async function fetchProjectSources(projectId: string): Promise<ProjectSource[]> {
  const res = await fetch(`${API_BASE}/projects/${projectId}/sources`, {
    headers: getHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch sources');
  }
  const data = await res.json();
  return data.sources || [];
}

export async function addSourceFile(
  projectId: string,
  file: File,
  autoSync: boolean = false
): Promise<ProjectSource> {
  const formData = new FormData();
  formData.append('sourceType', 'file');
  formData.append('file', file);
  formData.append('autoSync', String(autoSync));

  const res = await fetch(`${API_BASE}/projects/${projectId}/sources`, {
    method: 'POST',
    headers: getHeaders(),
    body: formData,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to add source');
  }

  const data = await res.json();
  return data.ingestion;
}

export async function addSourceUrl(
  projectId: string,
  sourceType: 'url' | 'github',
  sourceUrl: string,
  autoSync: boolean = false
): Promise<ProjectSource> {
  const res = await fetch(`${API_BASE}/projects/${projectId}/sources`, {
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      sourceType,
      sourceUrl,
      autoSync,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to add source');
  }

  const data = await res.json();
  return data.ingestion;
}

export async function deleteProjectSource(projectId: string, sourceId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/projects/${projectId}/sources/${sourceId}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete source');
  }
}

export async function syncProjectSource(
  projectId: string,
  sourceId: string
): Promise<{ added: number; updated: number; removed: number; total: number }> {
  const res = await fetch(`${API_BASE}/projects/${projectId}/sources/${sourceId}/sync`, {
    method: 'POST',
    headers: getHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to re-sync source');
  }
  return res.json();
}

// ============================================================
// Conversation API & Markdown Export
// ============================================================

export async function createConversation(
  projectId: string,
  title?: string
): Promise<Conversation> {
  const res = await fetch(`${API_BASE}/projects/${projectId}/conversations`, {
    method: 'POST',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ title }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to create conversation');
  }
  const data = await res.json();
  return data.conversation;
}

export async function fetchConversations(projectId: string): Promise<Conversation[]> {
  const res = await fetch(`${API_BASE}/projects/${projectId}/conversations`, {
    headers: getHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch conversations');
  }
  const data = await res.json();
  return data.conversations || [];
}

export async function fetchMessages(
  projectId: string,
  conversationId: string
): Promise<ServerMessage[]> {
  const res = await fetch(
    `${API_BASE}/projects/${projectId}/conversations/${conversationId}/messages`,
    { headers: getHeaders() }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch messages');
  }
  const data = await res.json();
  return data.messages || [];
}

export async function deleteConversation(
  projectId: string,
  conversationId: string
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/projects/${projectId}/conversations/${conversationId}`,
    { method: 'DELETE', headers: getHeaders() }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete conversation');
  }
}

export async function exportConversationMarkdown(
  projectId: string,
  conversationId: string
): Promise<string> {
  const res = await fetch(
    `${API_BASE}/projects/${projectId}/conversations/${conversationId}/export`,
    { headers: getHeaders() }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to export conversation');
  }
  return res.text();
}

// ============================================================
// Streaming Chat API
// ============================================================

export async function askQuestionStream(
  projectId: string,
  question: string,
  callbacks: {
    onSources: (sources: SourceCitation[]) => void;
    onConfidence: (confidence: ConfidenceSignal) => void;
    onDelta: (textChunk: string) => void;
    onDone: () => void;
    onError: (error: Error) => void;
  },
  conversationId?: string
): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/projects/${projectId}/chat?stream=true`, {
      method: 'POST',
      headers: getHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body: JSON.stringify({ question, conversationId }),
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.error || `Chat request failed: ${res.statusText}`);
    }

    if (!res.body) {
      throw new Error('Response body is null');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() || '';

      for (const block of lines) {
        const trimmed = block.trim();
        if (!trimmed) continue;

        let eventType = 'message';
        let eventData = '';

        for (const line of trimmed.split('\n')) {
          if (line.startsWith('event: ')) {
            eventType = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            eventData = line.slice(6).trim();
          }
        }

        if (eventType === 'sources') {
          try {
            const sources = JSON.parse(eventData);
            callbacks.onSources(sources);
          } catch (_) {}
        } else if (eventType === 'confidence') {
          try {
            const confidence = JSON.parse(eventData);
            callbacks.onConfidence(confidence);
          } catch (_) {}
        } else if (eventType === 'delta') {
          try {
            const parsed = JSON.parse(eventData);
            if (parsed.text) {
              callbacks.onDelta(parsed.text);
            }
          } catch (_) {}
        } else if (eventType === 'done') {
          callbacks.onDone();
          return;
        } else if (eventType === 'error') {
          try {
            const parsed = JSON.parse(eventData);
            callbacks.onError(new Error(parsed.error || 'Stream error'));
          } catch (_) {
            callbacks.onError(new Error('Stream error'));
          }
          return;
        }
      }
    }

    callbacks.onDone();
  } catch (err: any) {
    callbacks.onError(err);
  }
}
