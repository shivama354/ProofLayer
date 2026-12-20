import crypto from 'node:crypto';
import { Firestore } from '@google-cloud/firestore';
import type {
  ClaimVerificationResult,
  DashboardStats,
  Project,
  ProjectWithCounts,
  SavedPrompt,
  StoredDocumentMetadata,
  VerificationMode,
  VerificationSession,
  VerificationSessionSummary,
  VerificationSummaryCounts,
} from '../../shared/types.js';
import {
  AuthorizationError,
  CloudConfigurationError,
  getFirestoreDatabaseId,
  getGcpProjectId,
  isFirestoreConfigured,
  NotFoundError,
} from './cloudConfig.js';

export interface CreateDocumentRecordInput {
  id?: string;
  ownerId: string;
  projectId: string;
  filename: string;
  fileSizeBytes: number;
  contentSha256: string;
  storageBucket: string;
  storagePath: string;
  extractedTextPath: string;
  pageCount: number;
  pagesWithText: number;
  emptyPages: number[];
  wordCount: number;
  charCount: number;
  hasExtractableText: boolean;
  warning: string | null;
}

export interface CreateSessionInput {
  ownerId: string;
  projectId: string;
  documentId: string;
  documentFilename: string;
  mode: VerificationMode;
  question: string | null;
  savedPromptId: string | null;
  savedPromptName: string | null;
  exactPromptUsed: string;
  answer: string;
  claims: ClaimVerificationResult[];
  summary: VerificationSummaryCounts;
  model: string;
}

export interface PersistenceRepository {
  readonly isConfigured: () => boolean;

  // Dashboard
  getDashboardStats(ownerId: string): Promise<DashboardStats>;

  // Projects
  listProjects(ownerId: string): Promise<ProjectWithCounts[]>;
  getProject(ownerId: string, projectId: string, touchLastAccessed?: boolean): Promise<ProjectWithCounts>;
  createProject(ownerId: string, input: { name: string; description: string }): Promise<ProjectWithCounts>;
  updateProject(
    ownerId: string,
    projectId: string,
    input: { name?: string; description?: string }
  ): Promise<ProjectWithCounts>;
  deleteProject(ownerId: string, projectId: string): Promise<{ deletedDocuments: StoredDocumentMetadata[] }>;

  // Documents
  listDocuments(ownerId: string, projectId?: string): Promise<StoredDocumentMetadata[]>;
  getDocument(ownerId: string, documentId: string): Promise<StoredDocumentMetadata>;
  findDocumentByHash(
    ownerId: string,
    projectId: string,
    contentSha256: string
  ): Promise<StoredDocumentMetadata | null>;
  createDocument(input: CreateDocumentRecordInput): Promise<StoredDocumentMetadata>;
  deleteDocument(ownerId: string, documentId: string): Promise<StoredDocumentMetadata>;

  // Prompts
  listPrompts(ownerId: string): Promise<SavedPrompt[]>;
  getPrompt(ownerId: string, promptId: string): Promise<SavedPrompt>;
  createPrompt(
    ownerId: string,
    input: { name: string; description: string; promptText: string }
  ): Promise<SavedPrompt>;
  updatePrompt(
    ownerId: string,
    promptId: string,
    input: { name?: string; description?: string; promptText?: string }
  ): Promise<SavedPrompt>;
  deletePrompt(ownerId: string, promptId: string): Promise<void>;

  // Verification Sessions
  listSessions(
    ownerId: string,
    filters?: { projectId?: string; documentId?: string }
  ): Promise<VerificationSessionSummary[]>;
  getSession(ownerId: string, sessionId: string): Promise<VerificationSession>;
  createSession(input: CreateSessionInput): Promise<VerificationSession>;
  deleteSession(ownerId: string, sessionId: string): Promise<void>;
}

const COLLECTIONS = {
  projects: 'projects',
  documents: 'documents',
  prompts: 'prompts',
  sessions: 'verificationSessions',
} as const;

function toSessionSummary(
  session: VerificationSession,
  projectName?: string
): VerificationSessionSummary {
  return {
    id: session.id,
    ownerId: session.ownerId,
    projectId: session.projectId,
    projectName: projectName ?? session.projectName,
    documentId: session.documentId,
    documentFilename: session.documentFilename,
    mode: session.mode,
    question: session.question,
    savedPromptId: session.savedPromptId,
    savedPromptName: session.savedPromptName,
    exactPromptUsed: session.exactPromptUsed,
    summary: session.summary,
    model: session.model,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function assertOwnership(recordOwnerId: string, requestingUserId: string, label: string): void {
  if (recordOwnerId !== requestingUserId) {
    throw new AuthorizationError(`You do not have permission to access this ${label}.`, 403);
  }
}

export class FirestoreRepository implements PersistenceRepository {
  private db: Firestore | null = null;

  public isConfigured = (): boolean => {
    return isFirestoreConfigured();
  };

  private getDb(): Firestore {
    const projectId = getGcpProjectId();
    if (!projectId || !isFirestoreConfigured()) {
      throw new CloudConfigurationError(
        'Google Cloud Firestore is not configured. Set GCP_PROJECT_ID and Google Cloud credentials in your server .env file.'
      );
    }

    if (!this.db) {
      this.db = new Firestore({
        projectId,
        databaseId: getFirestoreDatabaseId(),
        ignoreUndefinedProperties: true,
      });
    }

    return this.db;
  }

  private wrapFirestoreError(error: unknown, action: string): never {
    if (
      error instanceof CloudConfigurationError ||
      error instanceof AuthorizationError ||
      error instanceof NotFoundError
    ) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new CloudConfigurationError(
      `Firestore error while ${action}. Ensure Firestore API is enabled in your GCP project and your service account has Cloud Datastore User permissions. (${message})`,
      502
    );
  }

  private async fetchOwnerProjectsRaw(ownerId: string): Promise<Project[]> {
    const db = this.getDb();
    const snap = await db
      .collection(COLLECTIONS.projects)
      .where('ownerId', '==', ownerId)
      .get();

    return snap.docs
      .map((d) => d.data() as Project)
      .sort((a, b) => b.lastAccessedAt.localeCompare(a.lastAccessedAt));
  }

  private async fetchOwnerDocumentsRaw(ownerId: string): Promise<StoredDocumentMetadata[]> {
    const db = this.getDb();
    const snap = await db
      .collection(COLLECTIONS.documents)
      .where('ownerId', '==', ownerId)
      .get();

    return snap.docs
      .map((d) => d.data() as StoredDocumentMetadata)
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  private async fetchOwnerSessionsRaw(ownerId: string): Promise<VerificationSession[]> {
    const db = this.getDb();
    const snap = await db
      .collection(COLLECTIONS.sessions)
      .where('ownerId', '==', ownerId)
      .get();

    return snap.docs
      .map((d) => d.data() as VerificationSession)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async getDashboardStats(ownerId: string): Promise<DashboardStats> {
    try {
      const [projects, documents, sessions] = await Promise.all([
        this.fetchOwnerProjectsRaw(ownerId),
        this.fetchOwnerDocumentsRaw(ownerId),
        this.fetchOwnerSessionsRaw(ownerId),
      ]);

      const projectNameById = new Map(projects.map((p) => [p.id, p.name]));
      const docCountByProject = new Map<string, number>();
      const sessionCountByProject = new Map<string, number>();

      for (const doc of documents) {
        docCountByProject.set(doc.projectId, (docCountByProject.get(doc.projectId) ?? 0) + 1);
      }

      let totalClaims = 0;
      let foundClaims = 0;
      let conflictingClaims = 0;
      let notLocatedClaims = 0;

      for (const session of sessions) {
        sessionCountByProject.set(
          session.projectId,
          (sessionCountByProject.get(session.projectId) ?? 0) + 1
        );
        totalClaims += session.summary?.total ?? 0;
        foundClaims += session.summary?.found ?? 0;
        conflictingClaims += session.summary?.conflicting ?? 0;
        notLocatedClaims += session.summary?.notLocated ?? 0;
      }

      const recentProjects: ProjectWithCounts[] = projects.slice(0, 5).map((p) => ({
        ...p,
        documentCount: docCountByProject.get(p.id) ?? 0,
        sessionCount: sessionCountByProject.get(p.id) ?? 0,
      }));

      const recentSessions: VerificationSessionSummary[] = sessions
        .slice(0, 6)
        .map((s) => toSessionSummary(s, projectNameById.get(s.projectId)));

      return {
        totalProjects: projects.length,
        totalDocuments: documents.length,
        totalSessions: sessions.length,
        totalClaims,
        foundClaims,
        conflictingClaims,
        notLocatedClaims,
        recentProjects,
        recentSessions,
      };
    } catch (error) {
      this.wrapFirestoreError(error, 'loading dashboard statistics');
    }
  }

  public async listProjects(ownerId: string): Promise<ProjectWithCounts[]> {
    try {
      const [projects, documents, sessions] = await Promise.all([
        this.fetchOwnerProjectsRaw(ownerId),
        this.fetchOwnerDocumentsRaw(ownerId),
        this.fetchOwnerSessionsRaw(ownerId),
      ]);

      const docCounts = new Map<string, number>();
      const sessionCounts = new Map<string, number>();

      for (const doc of documents) {
        docCounts.set(doc.projectId, (docCounts.get(doc.projectId) ?? 0) + 1);
      }
      for (const session of sessions) {
        sessionCounts.set(session.projectId, (sessionCounts.get(session.projectId) ?? 0) + 1);
      }

      return projects.map((p) => ({
        ...p,
        documentCount: docCounts.get(p.id) ?? 0,
        sessionCount: sessionCounts.get(p.id) ?? 0,
      }));
    } catch (error) {
      this.wrapFirestoreError(error, 'listing projects');
    }
  }

  public async getProject(
    ownerId: string,
    projectId: string,
    touchLastAccessed = false
  ): Promise<ProjectWithCounts> {
    try {
      const db = this.getDb();
      const ref = db.collection(COLLECTIONS.projects).doc(projectId);
      const snap = await ref.get();
      if (!snap.exists) {
        throw new NotFoundError('Project not found.');
      }

      const project = snap.data() as Project;
      assertOwnership(project.ownerId, ownerId, 'project');

      if (touchLastAccessed) {
        const now = new Date().toISOString();
        project.lastAccessedAt = now;
        await ref.update({ lastAccessedAt: now });
      }

      const [docs, sessions] = await Promise.all([
        this.listDocuments(ownerId, projectId),
        this.listSessions(ownerId, { projectId }),
      ]);

      return {
        ...project,
        documentCount: docs.length,
        sessionCount: sessions.length,
      };
    } catch (error) {
      this.wrapFirestoreError(error, 'fetching project');
    }
  }

  public async createProject(
    ownerId: string,
    input: { name: string; description: string }
  ): Promise<ProjectWithCounts> {
    try {
      const db = this.getDb();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const project: Project = {
        id,
        ownerId,
        name: input.name.trim(),
        description: input.description.trim(),
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now,
      };

      await db.collection(COLLECTIONS.projects).doc(id).set(project);
      return { ...project, documentCount: 0, sessionCount: 0 };
    } catch (error) {
      this.wrapFirestoreError(error, 'creating project');
    }
  }

  public async updateProject(
    ownerId: string,
    projectId: string,
    input: { name?: string; description?: string }
  ): Promise<ProjectWithCounts> {
    try {
      const db = this.getDb();
      const ref = db.collection(COLLECTIONS.projects).doc(projectId);
      const snap = await ref.get();
      if (!snap.exists) {
        throw new NotFoundError('Project not found.');
      }

      const existing = snap.data() as Project;
      assertOwnership(existing.ownerId, ownerId, 'project');

      const now = new Date().toISOString();
      const updated: Project = {
        ...existing,
        name: input.name !== undefined ? input.name.trim() : existing.name,
        description:
          input.description !== undefined ? input.description.trim() : existing.description,
        updatedAt: now,
        lastAccessedAt: now,
      };

      await ref.set(updated);

      const [docs, sessions] = await Promise.all([
        this.listDocuments(ownerId, projectId),
        this.listSessions(ownerId, { projectId }),
      ]);

      return {
        ...updated,
        documentCount: docs.length,
        sessionCount: sessions.length,
      };
    } catch (error) {
      this.wrapFirestoreError(error, 'updating project');
    }
  }

  public async deleteProject(
    ownerId: string,
    projectId: string
  ): Promise<{ deletedDocuments: StoredDocumentMetadata[] }> {
    try {
      const db = this.getDb();
      const projectRef = db.collection(COLLECTIONS.projects).doc(projectId);
      const projectSnap = await projectRef.get();
      if (!projectSnap.exists) {
        throw new NotFoundError('Project not found.');
      }

      const project = projectSnap.data() as Project;
      assertOwnership(project.ownerId, ownerId, 'project');

      const [docsSnap, sessionsSnap] = await Promise.all([
        db
          .collection(COLLECTIONS.documents)
          .where('ownerId', '==', ownerId)
          .where('projectId', '==', projectId)
          .get(),
        db
          .collection(COLLECTIONS.sessions)
          .where('ownerId', '==', ownerId)
          .where('projectId', '==', projectId)
          .get(),
      ]);

      const deletedDocuments = docsSnap.docs.map((d) => d.data() as StoredDocumentMetadata);

      const batch = db.batch();
      batch.delete(projectRef);
      for (const docSnap of docsSnap.docs) {
        batch.delete(docSnap.ref);
      }
      for (const sessSnap of sessionsSnap.docs) {
        batch.delete(sessSnap.ref);
      }
      await batch.commit();

      return { deletedDocuments };
    } catch (error) {
      this.wrapFirestoreError(error, 'deleting project');
    }
  }

  public async listDocuments(
    ownerId: string,
    projectId?: string
  ): Promise<StoredDocumentMetadata[]> {
    try {
      const [docs, projects] = await Promise.all([
        this.fetchOwnerDocumentsRaw(ownerId),
        this.fetchOwnerProjectsRaw(ownerId),
      ]);

      const projectNameById = new Map(projects.map((p) => [p.id, p.name]));

      return docs
        .filter((d) => (!projectId ? true : d.projectId === projectId))
        .map((d) => ({
          ...d,
          projectName: projectNameById.get(d.projectId) ?? d.projectName,
        }));
    } catch (error) {
      this.wrapFirestoreError(error, 'listing documents');
    }
  }

  public async getDocument(ownerId: string, documentId: string): Promise<StoredDocumentMetadata> {
    try {
      const db = this.getDb();
      const snap = await db.collection(COLLECTIONS.documents).doc(documentId).get();
      if (!snap.exists) {
        throw new NotFoundError('Document not found.');
      }

      const doc = snap.data() as StoredDocumentMetadata;
      assertOwnership(doc.ownerId, ownerId, 'document');
      return doc;
    } catch (error) {
      this.wrapFirestoreError(error, 'fetching document');
    }
  }

  public async findDocumentByHash(
    ownerId: string,
    projectId: string,
    contentSha256: string
  ): Promise<StoredDocumentMetadata | null> {
    try {
      const docs = await this.fetchOwnerDocumentsRaw(ownerId);
      return (
        docs.find(
          (d) => d.projectId === projectId && d.contentSha256 === contentSha256
        ) ?? null
      );
    } catch (error) {
      this.wrapFirestoreError(error, 'checking for duplicate document');
    }
  }

  public async createDocument(
    input: CreateDocumentRecordInput
  ): Promise<StoredDocumentMetadata> {
    try {
      const db = this.getDb();
      const id = input.id ?? crypto.randomUUID();
      const now = new Date().toISOString();

      const record: StoredDocumentMetadata = {
        id,
        ownerId: input.ownerId,
        projectId: input.projectId,
        filename: input.filename,
        fileSizeBytes: input.fileSizeBytes,
        contentSha256: input.contentSha256,
        storageBucket: input.storageBucket,
        storagePath: input.storagePath,
        extractedTextPath: input.extractedTextPath,
        pageCount: input.pageCount,
        pagesWithText: input.pagesWithText,
        emptyPages: input.emptyPages,
        wordCount: input.wordCount,
        charCount: input.charCount,
        hasExtractableText: input.hasExtractableText,
        warning: input.warning,
        uploadedAt: now,
        updatedAt: now,
      };

      await db.collection(COLLECTIONS.documents).doc(id).set(record);
      await db
        .collection(COLLECTIONS.projects)
        .doc(input.projectId)
        .update({ lastAccessedAt: now, updatedAt: now })
        .catch(() => {});

      return record;
    } catch (error) {
      this.wrapFirestoreError(error, 'saving document metadata');
    }
  }

  public async deleteDocument(
    ownerId: string,
    documentId: string
  ): Promise<StoredDocumentMetadata> {
    try {
      const db = this.getDb();
      const ref = db.collection(COLLECTIONS.documents).doc(documentId);
      const snap = await ref.get();
      if (!snap.exists) {
        throw new NotFoundError('Document not found.');
      }

      const doc = snap.data() as StoredDocumentMetadata;
      assertOwnership(doc.ownerId, ownerId, 'document');

      await ref.delete();
      return doc;
    } catch (error) {
      this.wrapFirestoreError(error, 'deleting document');
    }
  }

  public async listPrompts(ownerId: string): Promise<SavedPrompt[]> {
    try {
      const db = this.getDb();
      const snap = await db
        .collection(COLLECTIONS.prompts)
        .where('ownerId', '==', ownerId)
        .get();

      return snap.docs
        .map((d) => d.data() as SavedPrompt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch (error) {
      this.wrapFirestoreError(error, 'listing saved prompts');
    }
  }

  public async getPrompt(ownerId: string, promptId: string): Promise<SavedPrompt> {
    try {
      const db = this.getDb();
      const snap = await db.collection(COLLECTIONS.prompts).doc(promptId).get();
      if (!snap.exists) {
        throw new NotFoundError('Saved prompt not found.');
      }

      const prompt = snap.data() as SavedPrompt;
      assertOwnership(prompt.ownerId, ownerId, 'prompt');
      return prompt;
    } catch (error) {
      this.wrapFirestoreError(error, 'fetching saved prompt');
    }
  }

  public async createPrompt(
    ownerId: string,
    input: { name: string; description: string; promptText: string }
  ): Promise<SavedPrompt> {
    try {
      const db = this.getDb();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const prompt: SavedPrompt = {
        id,
        ownerId,
        name: input.name.trim(),
        description: input.description.trim(),
        promptText: input.promptText.trim(),
        createdAt: now,
        updatedAt: now,
      };

      await db.collection(COLLECTIONS.prompts).doc(id).set(prompt);
      return prompt;
    } catch (error) {
      this.wrapFirestoreError(error, 'creating saved prompt');
    }
  }

  public async updatePrompt(
    ownerId: string,
    promptId: string,
    input: { name?: string; description?: string; promptText?: string }
  ): Promise<SavedPrompt> {
    try {
      const db = this.getDb();
      const ref = db.collection(COLLECTIONS.prompts).doc(promptId);
      const snap = await ref.get();
      if (!snap.exists) {
        throw new NotFoundError('Saved prompt not found.');
      }

      const existing = snap.data() as SavedPrompt;
      assertOwnership(existing.ownerId, ownerId, 'prompt');

      const updated: SavedPrompt = {
        ...existing,
        name: input.name !== undefined ? input.name.trim() : existing.name,
        description:
          input.description !== undefined ? input.description.trim() : existing.description,
        promptText:
          input.promptText !== undefined ? input.promptText.trim() : existing.promptText,
        updatedAt: new Date().toISOString(),
      };

      await ref.set(updated);
      return updated;
    } catch (error) {
      this.wrapFirestoreError(error, 'updating saved prompt');
    }
  }

  public async deletePrompt(ownerId: string, promptId: string): Promise<void> {
    try {
      const db = this.getDb();
      const ref = db.collection(COLLECTIONS.prompts).doc(promptId);
      const snap = await ref.get();
      if (!snap.exists) {
        throw new NotFoundError('Saved prompt not found.');
      }

      const existing = snap.data() as SavedPrompt;
      assertOwnership(existing.ownerId, ownerId, 'prompt');
      await ref.delete();
    } catch (error) {
      this.wrapFirestoreError(error, 'deleting saved prompt');
    }
  }

  public async listSessions(
    ownerId: string,
    filters?: { projectId?: string; documentId?: string }
  ): Promise<VerificationSessionSummary[]> {
    try {
      const [sessions, projects] = await Promise.all([
        this.fetchOwnerSessionsRaw(ownerId),
        this.fetchOwnerProjectsRaw(ownerId),
      ]);

      const projectNameById = new Map(projects.map((p) => [p.id, p.name]));

      return sessions
        .filter((s) => {
          if (filters?.projectId && s.projectId !== filters.projectId) return false;
          if (filters?.documentId && s.documentId !== filters.documentId) return false;
          return true;
        })
        .map((s) => toSessionSummary(s, projectNameById.get(s.projectId)));
    } catch (error) {
      this.wrapFirestoreError(error, 'listing verification sessions');
    }
  }

  public async getSession(ownerId: string, sessionId: string): Promise<VerificationSession> {
    try {
      const db = this.getDb();
      const snap = await db.collection(COLLECTIONS.sessions).doc(sessionId).get();
      if (!snap.exists) {
        throw new NotFoundError('Verification session not found.');
      }

      const session = snap.data() as VerificationSession;
      assertOwnership(session.ownerId, ownerId, 'verification session');

      // Attach latest project name if still exists
      const projectSnap = await db.collection(COLLECTIONS.projects).doc(session.projectId).get();
      const projectName = projectSnap.exists ? (projectSnap.data() as Project).name : undefined;

      return { ...session, projectName };
    } catch (error) {
      this.wrapFirestoreError(error, 'fetching verification session');
    }
  }

  public async createSession(input: CreateSessionInput): Promise<VerificationSession> {
    try {
      const db = this.getDb();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const session: VerificationSession = {
        id,
        ownerId: input.ownerId,
        projectId: input.projectId,
        documentId: input.documentId,
        documentFilename: input.documentFilename,
        mode: input.mode,
        question: input.question,
        savedPromptId: input.savedPromptId,
        savedPromptName: input.savedPromptName,
        exactPromptUsed: input.exactPromptUsed,
        answer: input.answer,
        claims: input.claims,
        summary: input.summary,
        model: input.model,
        createdAt: now,
        updatedAt: now,
      };

      await db.collection(COLLECTIONS.sessions).doc(id).set(session);
      await db
        .collection(COLLECTIONS.projects)
        .doc(input.projectId)
        .update({ lastAccessedAt: now, updatedAt: now })
        .catch(() => {});

      return session;
    } catch (error) {
      this.wrapFirestoreError(error, 'saving verification session');
    }
  }

  public async deleteSession(ownerId: string, sessionId: string): Promise<void> {
    try {
      const db = this.getDb();
      const ref = db.collection(COLLECTIONS.sessions).doc(sessionId);
      const snap = await ref.get();
      if (!snap.exists) {
        throw new NotFoundError('Verification session not found.');
      }

      const existing = snap.data() as VerificationSession;
      assertOwnership(existing.ownerId, ownerId, 'verification session');
      await ref.delete();
    } catch (error) {
      this.wrapFirestoreError(error, 'deleting verification session');
    }
  }
}
