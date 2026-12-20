import type {
  AuthUser,
  DashboardStats,
  DocumentSummary,
  HealthResponse,
  ProjectDetailResponse,
  ProjectWithCounts,
  SavedPrompt,
  StoredDocumentMetadata,
  VerificationMode,
  VerificationResponse,
  VerificationSession,
  VerificationSessionSummary,
} from '../../shared/types';
import { getCurrentIdToken } from './firebaseAuth';

export class ApiClientError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

async function buildAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const token = await getCurrentIdToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const body = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const message =
      body && typeof body.error === 'string'
        ? body.error
        : `Request failed with status ${response.status}.`;
    throw new ApiClientError(message, response.status);
  }

  if (body === null) {
    throw new ApiClientError('Server returned an unexpected non-JSON response.', response.status);
  }

  return body as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health');
  return parseJsonOrThrow<HealthResponse>(response);
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser }> {
  const response = await fetch('/api/me', {
    headers: await buildAuthHeaders(),
  });
  return parseJsonOrThrow<{ user: AuthUser }>(response);
}

export async function fetchDashboard(): Promise<DashboardStats> {
  const response = await fetch('/api/dashboard', {
    headers: await buildAuthHeaders(),
  });
  return parseJsonOrThrow<DashboardStats>(response);
}

// =============================================================================
// Projects
// =============================================================================
export async function listProjects(): Promise<ProjectWithCounts[]> {
  const response = await fetch('/api/projects', {
    headers: await buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ projects: ProjectWithCounts[] }>(response);
  return data.projects;
}

export async function createProject(input: {
  name: string;
  description: string;
}): Promise<ProjectWithCounts> {
  const response = await fetch('/api/projects', {
    method: 'POST',
    headers: await buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<ProjectWithCounts>(response);
}

export async function getProjectDetail(projectId: string): Promise<ProjectDetailResponse> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    headers: await buildAuthHeaders(),
  });
  return parseJsonOrThrow<ProjectDetailResponse>(response);
}

export async function updateProject(
  projectId: string,
  input: { name?: string; description?: string }
): Promise<ProjectWithCounts> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: await buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<ProjectWithCounts>(response);
}

export async function deleteProject(projectId: string): Promise<void> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers: await buildAuthHeaders(),
  });
  await parseJsonOrThrow<void>(response);
}

// =============================================================================
// Document Library
// =============================================================================
export async function listDocuments(projectId?: string): Promise<StoredDocumentMetadata[]> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const response = await fetch(`/api/documents${qs}`, {
    headers: await buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ documents: StoredDocumentMetadata[] }>(response);
  return data.documents;
}

export async function uploadPdfDocument(
  file: File,
  projectId: string
): Promise<DocumentSummary> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('projectId', projectId);

  const response = await fetch('/api/documents/upload', {
    method: 'POST',
    headers: await buildAuthHeaders(),
    body: formData,
  });

  return parseJsonOrThrow<DocumentSummary>(response);
}

export async function getDocumentSummary(documentId: string): Promise<DocumentSummary> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}`, {
    headers: await buildAuthHeaders(),
  });
  return parseJsonOrThrow<DocumentSummary>(response);
}

export async function downloadDocumentPdf(documentId: string, filename: string): Promise<void> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/download`, {
    headers: await buildAuthHeaders(),
  });
  if (!response.ok) {
    await parseJsonOrThrow(response);
    return;
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function deletePdfDocument(documentId: string): Promise<void> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}`, {
    method: 'DELETE',
    headers: await buildAuthHeaders(),
  });
  await parseJsonOrThrow<void>(response);
}

// =============================================================================
// Prompt Library
// =============================================================================
export async function listPrompts(): Promise<SavedPrompt[]> {
  const response = await fetch('/api/prompts', {
    headers: await buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ prompts: SavedPrompt[] }>(response);
  return data.prompts;
}

export async function createPrompt(input: {
  name: string;
  description: string;
  promptText: string;
}): Promise<SavedPrompt> {
  const response = await fetch('/api/prompts', {
    method: 'POST',
    headers: await buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<SavedPrompt>(response);
}

export async function updatePrompt(
  promptId: string,
  input: { name?: string; description?: string; promptText?: string }
): Promise<SavedPrompt> {
  const response = await fetch(`/api/prompts/${encodeURIComponent(promptId)}`, {
    method: 'PATCH',
    headers: await buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<SavedPrompt>(response);
}

export async function deletePrompt(promptId: string): Promise<void> {
  const response = await fetch(`/api/prompts/${encodeURIComponent(promptId)}`, {
    method: 'DELETE',
    headers: await buildAuthHeaders(),
  });
  await parseJsonOrThrow<void>(response);
}

// =============================================================================
// Verification & History
// =============================================================================
export async function verifyDocumentClaims(params: {
  documentId: string;
  mode: VerificationMode;
  question?: string;
  statement?: string;
  savedPromptId?: string | null;
}): Promise<VerificationResponse> {
  const response = await fetch('/api/verify', {
    method: 'POST',
    headers: await buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });

  return parseJsonOrThrow<VerificationResponse>(response);
}

export async function listSessions(filters?: {
  projectId?: string;
  documentId?: string;
}): Promise<VerificationSessionSummary[]> {
  const params = new URLSearchParams();
  if (filters?.projectId) params.set('projectId', filters.projectId);
  if (filters?.documentId) params.set('documentId', filters.documentId);
  const qs = params.toString() ? `?${params.toString()}` : '';

  const response = await fetch(`/api/sessions${qs}`, {
    headers: await buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ sessions: VerificationSessionSummary[] }>(response);
  return data.sessions;
}

export async function getSessionDetail(sessionId: string): Promise<VerificationSession> {
  const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    headers: await buildAuthHeaders(),
  });
  return parseJsonOrThrow<VerificationSession>(response);
}

export async function deleteSession(sessionId: string): Promise<void> {
  const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    headers: await buildAuthHeaders(),
  });
  await parseJsonOrThrow<void>(response);
}
