import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createApp, type VerificationEngine } from './index.js';
import { AuthorizationError, NotFoundError } from './services/cloudConfig.js';
import type {
  CreateDocumentRecordInput,
  CreateSessionInput,
  PersistenceRepository,
} from './services/firestoreRepository.js';
import {
  buildDocumentStoragePaths,
  type BlobStorageService,
} from './services/gcsStorage.js';
import type {
  AuthUser,
  DashboardStats,
  DocumentSummary,
  ExtractedPage,
  HealthResponse,
  Project,
  ProjectDetailResponse,
  ProjectWithCounts,
  SavedPrompt,
  StoredDocumentMetadata,
  VerificationResponse,
  VerificationSession,
  VerificationSessionSummary,
} from '../shared/types.js';

/**
 * Isolated test double for PersistenceRepository used ONLY inside automated tests
 * to verify Express route contracts, ownership isolation, prompt snapshots, and aggregations
 * without requiring live GCP credentials in CI/local unit tests.
 */
class TestPersistenceRepository implements PersistenceRepository {
  private readonly projects = new Map<string, Project>();
  private readonly documents = new Map<string, StoredDocumentMetadata>();
  private readonly prompts = new Map<string, SavedPrompt>();
  private readonly sessions = new Map<string, VerificationSession>();

  public isConfigured = () => true;

  private assertOwner(ownerId: string, requestingUid: string, label: string) {
    if (ownerId !== requestingUid) {
      throw new AuthorizationError(`You do not have permission to access this ${label}.`, 403);
    }
  }

  public async getDashboardStats(ownerId: string): Promise<DashboardStats> {
    const projects = await this.listProjects(ownerId);
    const docs = await this.listDocuments(ownerId);
    const sessions = await this.listSessions(ownerId);

    let totalClaims = 0;
    let foundClaims = 0;
    let conflictingClaims = 0;
    let notLocatedClaims = 0;

    for (const s of sessions) {
      totalClaims += s.summary.total;
      foundClaims += s.summary.found;
      conflictingClaims += s.summary.conflicting;
      notLocatedClaims += s.summary.notLocated;
    }

    return {
      totalProjects: projects.length,
      totalDocuments: docs.length,
      totalSessions: sessions.length,
      totalClaims,
      foundClaims,
      conflictingClaims,
      notLocatedClaims,
      recentProjects: projects.slice(0, 5),
      recentSessions: sessions.slice(0, 6),
    };
  }

  public async listProjects(ownerId: string): Promise<ProjectWithCounts[]> {
    const owned = Array.from(this.projects.values())
      .filter((p) => p.ownerId === ownerId)
      .sort((a, b) => b.lastAccessedAt.localeCompare(a.lastAccessedAt));

    return owned.map((p) => ({
      ...p,
      documentCount: Array.from(this.documents.values()).filter(
        (d) => d.ownerId === ownerId && d.projectId === p.id
      ).length,
      sessionCount: Array.from(this.sessions.values()).filter(
        (s) => s.ownerId === ownerId && s.projectId === p.id
      ).length,
    }));
  }

  public async getProject(
    ownerId: string,
    projectId: string,
    touchLastAccessed = false
  ): Promise<ProjectWithCounts> {
    const p = this.projects.get(projectId);
    if (!p) throw new NotFoundError('Project not found.');
    this.assertOwner(p.ownerId, ownerId, 'project');
    if (touchLastAccessed) {
      p.lastAccessedAt = new Date().toISOString();
    }
    return {
      ...p,
      documentCount: Array.from(this.documents.values()).filter((d) => d.projectId === p.id).length,
      sessionCount: Array.from(this.sessions.values()).filter((s) => s.projectId === p.id).length,
    };
  }

  public async createProject(
    ownerId: string,
    input: { name: string; description: string }
  ): Promise<ProjectWithCounts> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const project: Project = {
      id,
      ownerId,
      name: input.name,
      description: input.description,
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: now,
    };
    this.projects.set(id, project);
    return { ...project, documentCount: 0, sessionCount: 0 };
  }

  public async updateProject(
    ownerId: string,
    projectId: string,
    input: { name?: string; description?: string }
  ): Promise<ProjectWithCounts> {
    const p = this.projects.get(projectId);
    if (!p) throw new NotFoundError('Project not found.');
    this.assertOwner(p.ownerId, ownerId, 'project');
    if (input.name !== undefined) p.name = input.name.trim();
    if (input.description !== undefined) p.description = input.description.trim();
    p.updatedAt = new Date().toISOString();
    p.lastAccessedAt = p.updatedAt;
    return this.getProject(ownerId, projectId, false);
  }

  public async deleteProject(
    ownerId: string,
    projectId: string
  ): Promise<{ deletedDocuments: StoredDocumentMetadata[] }> {
    const p = this.projects.get(projectId);
    if (!p) throw new NotFoundError('Project not found.');
    this.assertOwner(p.ownerId, ownerId, 'project');
    this.projects.delete(projectId);

    const deletedDocuments: StoredDocumentMetadata[] = [];
    for (const [id, d] of this.documents.entries()) {
      if (d.projectId === projectId) {
        deletedDocuments.push(d);
        this.documents.delete(id);
      }
    }
    for (const [id, s] of this.sessions.entries()) {
      if (s.projectId === projectId) {
        this.sessions.delete(id);
      }
    }
    return { deletedDocuments };
  }

  public async listDocuments(
    ownerId: string,
    projectId?: string
  ): Promise<StoredDocumentMetadata[]> {
    return Array.from(this.documents.values())
      .filter((d) => d.ownerId === ownerId && (!projectId || d.projectId === projectId))
      .map((d) => ({ ...d, projectName: this.projects.get(d.projectId)?.name }))
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  public async getDocument(ownerId: string, documentId: string): Promise<StoredDocumentMetadata> {
    const d = this.documents.get(documentId);
    if (!d) throw new NotFoundError('Document not found.');
    this.assertOwner(d.ownerId, ownerId, 'document');
    return { ...d, projectName: this.projects.get(d.projectId)?.name };
  }

  public async findDocumentByHash(
    ownerId: string,
    projectId: string,
    contentSha256: string
  ): Promise<StoredDocumentMetadata | null> {
    return (
      Array.from(this.documents.values()).find(
        (d) =>
          d.ownerId === ownerId &&
          d.projectId === projectId &&
          d.contentSha256 === contentSha256
      ) ?? null
    );
  }

  public async createDocument(
    input: CreateDocumentRecordInput
  ): Promise<StoredDocumentMetadata> {
    const id = input.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    const record: StoredDocumentMetadata = {
      ...input,
      id,
      uploadedAt: now,
      updatedAt: now,
    };
    this.documents.set(id, record);
    return record;
  }

  public async deleteDocument(
    ownerId: string,
    documentId: string
  ): Promise<StoredDocumentMetadata> {
    const d = this.documents.get(documentId);
    if (!d) throw new NotFoundError('Document not found.');
    this.assertOwner(d.ownerId, ownerId, 'document');
    this.documents.delete(documentId);
    return d;
  }

  public async listPrompts(ownerId: string): Promise<SavedPrompt[]> {
    return Array.from(this.prompts.values())
      .filter((p) => p.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public async getPrompt(ownerId: string, promptId: string): Promise<SavedPrompt> {
    const p = this.prompts.get(promptId);
    if (!p) throw new NotFoundError('Saved prompt not found.');
    this.assertOwner(p.ownerId, ownerId, 'prompt');
    return { ...p };
  }

  public async createPrompt(
    ownerId: string,
    input: { name: string; description: string; promptText: string }
  ): Promise<SavedPrompt> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const prompt: SavedPrompt = {
      id,
      ownerId,
      name: input.name,
      description: input.description,
      promptText: input.promptText,
      createdAt: now,
      updatedAt: now,
    };
    this.prompts.set(id, prompt);
    return { ...prompt };
  }

  public async updatePrompt(
    ownerId: string,
    promptId: string,
    input: { name?: string; description?: string; promptText?: string }
  ): Promise<SavedPrompt> {
    const p = this.prompts.get(promptId);
    if (!p) throw new NotFoundError('Saved prompt not found.');
    this.assertOwner(p.ownerId, ownerId, 'prompt');
    if (input.name !== undefined) p.name = input.name.trim();
    if (input.description !== undefined) p.description = input.description.trim();
    if (input.promptText !== undefined) p.promptText = input.promptText.trim();
    p.updatedAt = new Date().toISOString();
    return { ...p };
  }

  public async deletePrompt(ownerId: string, promptId: string): Promise<void> {
    const p = this.prompts.get(promptId);
    if (!p) throw new NotFoundError('Saved prompt not found.');
    this.assertOwner(p.ownerId, ownerId, 'prompt');
    this.prompts.delete(promptId);
  }

  public async listSessions(
    ownerId: string,
    filters?: { projectId?: string; documentId?: string }
  ): Promise<VerificationSessionSummary[]> {
    return Array.from(this.sessions.values())
      .filter((s) => {
        if (s.ownerId !== ownerId) return false;
        if (filters?.projectId && s.projectId !== filters.projectId) return false;
        if (filters?.documentId && s.documentId !== filters.documentId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({
        id: s.id,
        ownerId: s.ownerId,
        projectId: s.projectId,
        projectName: this.projects.get(s.projectId)?.name,
        documentId: s.documentId,
        documentFilename: s.documentFilename,
        mode: s.mode,
        question: s.question,
        savedPromptId: s.savedPromptId,
        savedPromptName: s.savedPromptName,
        exactPromptUsed: s.exactPromptUsed,
        summary: s.summary,
        model: s.model,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      }));
  }

  public async getSession(ownerId: string, sessionId: string): Promise<VerificationSession> {
    const s = this.sessions.get(sessionId);
    if (!s) throw new NotFoundError('Verification session not found.');
    this.assertOwner(s.ownerId, ownerId, 'verification session');
    return { ...s, projectName: this.projects.get(s.projectId)?.name };
  }

  public async createSession(input: CreateSessionInput): Promise<VerificationSession> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const session: VerificationSession = {
      ...input,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(id, session);
    return { ...session };
  }

  public async deleteSession(ownerId: string, sessionId: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (!s) throw new NotFoundError('Verification session not found.');
    this.assertOwner(s.ownerId, ownerId, 'verification session');
    this.sessions.delete(sessionId);
  }
}

class TestBlobStorage implements BlobStorageService {
  public readonly objects = new Map<string, Buffer>();
  public uploadCount = 0;

  public isConfigured = () => true;

  public async uploadDocumentArtifacts(params: {
    ownerId: string;
    projectId: string;
    documentId: string;
    pdfBuffer: Buffer;
    pages: ExtractedPage[];
  }) {
    this.uploadCount++;
    const paths = buildDocumentStoragePaths(params);
    this.objects.set(paths.storagePath, Buffer.from(params.pdfBuffer));
    this.objects.set(paths.extractedTextPath, Buffer.from(JSON.stringify(params.pages), 'utf8'));
    return {
      bucket: 'test-private-bucket',
      ...paths,
    };
  }

  public async downloadExtractedPages(extractedTextPath: string): Promise<ExtractedPage[]> {
    const buf = this.objects.get(extractedTextPath);
    if (!buf) throw new Error(`Missing test object ${extractedTextPath}`);
    return JSON.parse(buf.toString('utf8')) as ExtractedPage[];
  }

  public async downloadPdfBuffer(storagePath: string): Promise<Buffer> {
    const buf = this.objects.get(storagePath);
    if (!buf) throw new Error(`Missing test object ${storagePath}`);
    return buf;
  }

  public async deleteDocumentArtifacts(params: {
    storagePath: string;
    extractedTextPath: string;
  }): Promise<void> {
    this.objects.delete(params.storagePath);
    this.objects.delete(params.extractedTextPath);
  }
}

async function makePdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([612, 792]);
    if (text.trim()) {
      page.drawText(text, { x: 50, y: 720, size: 12, font });
    }
  }
  return doc.save();
}

const USERS: Record<string, AuthUser> = {
  'token-alice': {
    uid: 'user-alice',
    email: 'alice@example.com',
    displayName: 'Alice',
    authMode: 'firebase',
  },
  'token-bob': {
    uid: 'user-bob',
    email: 'bob@example.com',
    displayName: 'Bob',
    authMode: 'firebase',
  },
};

let server: Server;
let baseUrl: string;
let repo: TestPersistenceRepository;
let blobStorage: TestBlobStorage;

const testEngine: VerificationEngine = {
  generateGroundedAnswer: async (_doc, question) =>
    `Grounded answer for: ${question}`,
  extractFactualClaims: async (_answer, question) => [
    question ? `Claim derived from: ${question}` : 'Extracted factual claim',
  ],
  verifyClaimsAgainstDocument: async (doc, claims) =>
    claims.map((claim, idx) => ({
      id: `claim-${idx + 1}`,
      claim,
      status: claim.toLowerCase().includes('absolute') ? 'CONFLICTING' : 'FOUND',
      quote: doc.pages[0]?.text ?? null,
      pageNumber: doc.pages[0]?.pageNumber ?? null,
      reasoning: claim.toLowerCase().includes('absolute')
        ? 'Contradicted by restriction clause.'
        : 'Supported by page 1.',
      retrievedPassages: [],
    })),
};

beforeAll(async () => {
  repo = new TestPersistenceRepository();
  blobStorage = new TestBlobStorage();

  const app = createApp({
    repository: repo,
    storage: blobStorage,
    verificationEngine: testEngine,
    forceAuthMode: 'firebase',
    tokenVerifier: async (token) => {
      const user = USERS[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

const authHeaders = (token: 'token-alice' | 'token-bob', extra?: Record<string, string>) => ({
  Authorization: `Bearer ${token}`,
  ...(extra ?? {}),
});

describe('ProofLayer Persistent Platform APIs & Security', () => {
  it('returns health status without leaking secrets and blocks unauthenticated API requests', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const body = (await healthRes.json()) as HealthResponse;
    expect(body.ok).toBe(true);
    expect(body.firestoreConfigured).toBe(true);
    expect(body.storageConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain('AIza');

    const unauthRes = await fetch(`${baseUrl}/api/projects`);
    expect(unauthRes.status).toBe(401);
  });

  it('supports project CRUD, private PDF upload with deduplication, saved prompt snapshots, multi-session history, and live dashboard metrics', async () => {
    // 1. Create a project as Alice
    const createProjRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: 'Constitution Research',
        description: 'Fundamental rights audit',
      }),
    });
    expect(createProjRes.status).toBe(201);
    const project = (await createProjRes.json()) as ProjectWithCounts;
    expect(project.ownerId).toBe('user-alice');

    // 2. Rename project
    const renameRes = await fetch(`${baseUrl}/api/projects/${project.id}`, {
      method: 'PATCH',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: 'Indian Constitution Audit' }),
    });
    expect(renameRes.status).toBe(200);
    expect(((await renameRes.json()) as ProjectWithCounts).name).toBe('Indian Constitution Audit');

    // 3. Upload PDF privately and verify deduplication on identical re-upload
    const pdfBytes = await makePdf([
      'Article 19(1)(a) guarantees freedom of speech and expression.',
      'Article 19(2) allows reasonable restrictions.',
    ]);
    const uploadOnce = async () => {
      const form = new FormData();
      form.append(
        'file',
        new Blob([Buffer.from(pdfBytes)], { type: 'application/pdf' }),
        'constitution.pdf'
      );
      form.append('projectId', project.id);
      return fetch(`${baseUrl}/api/documents/upload`, {
        method: 'POST',
        headers: authHeaders('token-alice'),
        body: form,
      });
    };

    const up1 = await uploadOnce();
    expect(up1.status).toBe(201);
    const doc1 = (await up1.json()) as DocumentSummary;
    expect(doc1.storagePath).toContain(`users/user-alice/projects/${project.id}/documents/${doc1.id}/original.pdf`);
    expect(doc1.deduplicated).toBe(false);
    expect(blobStorage.uploadCount).toBe(1);

    const up2 = await uploadOnce();
    expect(up2.status).toBe(200);
    const docDup = (await up2.json()) as DocumentSummary;
    expect(docDup.id).toBe(doc1.id);
    expect(docDup.deduplicated).toBe(true);
    expect(blobStorage.uploadCount).toBe(1); // Avoided duplicate storage upload!

    // Private PDF download works for owner
    const dlRes = await fetch(`${baseUrl}/api/documents/${doc1.id}/download`, {
      headers: authHeaders('token-alice'),
    });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-type')).toBe('application/pdf');
    expect(dlRes.headers.get('cache-control')).toContain('private');

    // 4. Create saved prompt in Prompt Library
    const promptRes = await fetch(`${baseUrl}/api/prompts`, {
      method: 'POST',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: 'Absolutism Check',
        description: 'Tests whether a right is absolute',
        promptText: 'Does Article 19(1)(a) grant an absolute right without restrictions?',
      }),
    });
    expect(promptRes.status).toBe(201);
    const savedPrompt = (await promptRes.json()) as SavedPrompt;

    // 5. Run first verification session using saved prompt
    const verify1Res = await fetch(`${baseUrl}/api/verify`, {
      method: 'POST',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        documentId: doc1.id,
        mode: 'question',
        savedPromptId: savedPrompt.id,
      }),
    });
    expect(verify1Res.status).toBe(201);
    const session1 = (await verify1Res.json()) as VerificationResponse;
    expect(session1.summary.conflicting).toBe(1);
    expect(session1.exactPromptUsed).toBe(
      'Does Article 19(1)(a) grant an absolute right without restrictions?'
    );

    // 6. Edit the saved prompt and confirm session 1 preserves its ORIGINAL prompt text
    const editPromptRes = await fetch(`${baseUrl}/api/prompts/${savedPrompt.id}`, {
      method: 'PATCH',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        promptText: 'UPDATED PROMPT TEXT AFTER SESSION 1',
      }),
    });
    expect(editPromptRes.status).toBe(200);

    const session1Reload = (await (
      await fetch(`${baseUrl}/api/sessions/${session1.id}`, {
        headers: authHeaders('token-alice'),
      })
    ).json()) as VerificationSession;
    expect(session1Reload.exactPromptUsed).toBe(
      'Does Article 19(1)(a) grant an absolute right without restrictions?'
    );

    // 7. Run a second verification session on the same PDF without overwriting session 1
    const verify2Res = await fetch(`${baseUrl}/api/verify`, {
      method: 'POST',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        documentId: doc1.id,
        mode: 'question',
        question: 'Does Article 19(1)(a) guarantee freedom of speech?',
      }),
    });
    expect(verify2Res.status).toBe(201);
    const session2 = (await verify2Res.json()) as VerificationResponse;
    expect(session2.id).not.toBe(session1.id);
    expect(session2.summary.found).toBe(1);

    // Verify project restores documents and both sessions
    const projDetail = (await (
      await fetch(`${baseUrl}/api/projects/${project.id}`, {
        headers: authHeaders('token-alice'),
      })
    ).json()) as ProjectDetailResponse;
    expect(projDetail.documents).toHaveLength(1);
    expect(projDetail.sessions).toHaveLength(2);

    // Verify live Dashboard aggregations reflect actual persisted records
    const dash = (await (
      await fetch(`${baseUrl}/api/dashboard`, {
        headers: authHeaders('token-alice'),
      })
    ).json()) as DashboardStats;
    expect(dash.totalProjects).toBe(1);
    expect(dash.totalDocuments).toBe(1);
    expect(dash.totalSessions).toBe(2);
    expect(dash.totalClaims).toBe(2);
    expect(dash.foundClaims).toBe(1);
    expect(dash.conflictingClaims).toBe(1);
    expect(dash.notLocatedClaims).toBe(0);

    // 8. Enforce strict multi-user ownership isolation (Bob cannot access Alice's data)
    expect(
      (await fetch(`${baseUrl}/api/projects/${project.id}`, { headers: authHeaders('token-bob') }))
        .status
    ).toBe(403);
    expect(
      (await fetch(`${baseUrl}/api/documents/${doc1.id}`, { headers: authHeaders('token-bob') }))
        .status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/api/documents/${doc1.id}/download`, {
          headers: authHeaders('token-bob'),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/api/sessions/${session1.id}`, {
          headers: authHeaders('token-bob'),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/api/prompts/${savedPrompt.id}`, {
          method: 'DELETE',
          headers: authHeaders('token-bob'),
        })
      ).status
    ).toBe(403);

    const bobDash = (await (
      await fetch(`${baseUrl}/api/dashboard`, { headers: authHeaders('token-bob') })
    ).json()) as DashboardStats;
    expect(bobDash.totalProjects).toBe(0);
    expect(bobDash.totalDocuments).toBe(0);
    expect(bobDash.totalSessions).toBe(0);

    // 9. Empty PDF warning + blocked from verification
    const emptyBytes = await makePdf(['']);
    const emptyForm = new FormData();
    emptyForm.append(
      'file',
      new Blob([Buffer.from(emptyBytes)], { type: 'application/pdf' }),
      'scanned.pdf'
    );
    emptyForm.append('projectId', project.id);
    const emptyUpload = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: authHeaders('token-alice'),
      body: emptyForm,
    });
    expect(emptyUpload.status).toBe(201);
    const scannedDoc = (await emptyUpload.json()) as DocumentSummary;
    expect(scannedDoc.hasExtractableText).toBe(false);
    expect(scannedDoc.warning).toMatch(/No extractable text/i);

    const blockedVerify = await fetch(`${baseUrl}/api/verify`, {
      method: 'POST',
      headers: authHeaders('token-alice', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        documentId: scannedDoc.id,
        mode: 'question',
        question: 'What does this say?',
      }),
    });
    expect(blockedVerify.status).toBe(400);

    // 10. Deleting project cleans up private GCS artifacts
    const delProj = await fetch(`${baseUrl}/api/projects/${project.id}`, {
      method: 'DELETE',
      headers: authHeaders('token-alice'),
    });
    expect(delProj.status).toBe(204);
    expect(blobStorage.objects.size).toBe(0);
  });
});
