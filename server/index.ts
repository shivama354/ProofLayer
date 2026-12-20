import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import multer from 'multer';
import type {
  DocumentSummary,
  HealthResponse,
  ProjectDetailResponse,
  VerificationMode,
  VerificationResponse,
} from '../shared/types.js';
import {
  extractTextFromPdf,
  PdfExtractionError,
} from './services/pdfExtractor.js';
import { buildPassages } from './services/retriever.js';
import {
  extractFactualClaims,
  GeminiServiceError,
  generateGroundedAnswer,
  getConfiguredModel,
  isApiKeyConfigured,
  loadServerEnv,
  verifyClaimsAgainstDocument,
  type VerifiableDocument,
} from './services/geminiVerifier.js';
import {
  AuthorizationError,
  CloudConfigurationError,
  getAuthMode,
  getFirebaseClientConfig,
  getGcpProjectId,
  getGcsBucketName,
  getMissingCloudSetup,
  NotFoundError,
  ValidationError,
} from './services/cloudConfig.js';
import {
  FirestoreRepository,
  type PersistenceRepository,
} from './services/firestoreRepository.js';
import {
  GcsStorageService,
  type BlobStorageService,
} from './services/gcsStorage.js';
import {
  createAuthMiddleware,
  requireUser,
  type AuthenticatedRequest,
  type TokenVerifier,
} from './middleware/auth.js';

loadServerEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3001;
const MAX_PDF_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const isPdfMime = file.mimetype === 'application/pdf';
    const isPdfExt = file.originalname.toLowerCase().endsWith('.pdf');
    if (isPdfMime || isPdfExt) {
      cb(null, true);
    } else {
      cb(new PdfExtractionError('Only PDF files (.pdf) are supported.', 400));
    }
  },
});

export interface VerificationEngine {
  generateGroundedAnswer: typeof generateGroundedAnswer;
  extractFactualClaims: typeof extractFactualClaims;
  verifyClaimsAgainstDocument: typeof verifyClaimsAgainstDocument;
}

export interface AppDependencies {
  repository?: PersistenceRepository;
  storage?: BlobStorageService;
  verificationEngine?: VerificationEngine;
  tokenVerifier?: TokenVerifier;
  forceAuthMode?: 'firebase' | 'dev';
}

function sanitizeDownloadFilename(filename: string): string {
  return filename.replace(/[^a-zA-Z0-9._ -]/g, '_');
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  const repository = deps.repository ?? new FirestoreRepository();
  const storage = deps.storage ?? new GcsStorageService();
  const engine: VerificationEngine = deps.verificationEngine ?? {
    generateGroundedAnswer,
    extractFactualClaims,
    verifyClaimsAgainstDocument,
  };

  const authMiddleware = createAuthMiddleware({
    tokenVerifier: deps.tokenVerifier,
    forceAuthMode: deps.forceAuthMode,
  });

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  // Public health endpoint (never exposes secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    const authMode = deps.forceAuthMode ?? getAuthMode();
    const payload: HealthResponse = {
      ok: true,
      apiKeyConfigured: isApiKeyConfigured(),
      model: getConfiguredModel(),
      firestoreConfigured: repository.isConfigured(),
      storageConfigured: storage.isConfigured(),
      gcpProjectId: getGcpProjectId(),
      gcsBucketName: getGcsBucketName(),
      authMode,
      firebaseClientConfig: authMode === 'firebase' ? getFirebaseClientConfig() : null,
      missingSetup:
        repository.isConfigured() && storage.isConfigured() && authMode !== 'unconfigured'
          ? []
          : getMissingCloudSetup(),
    };
    res.json(payload);
  });

  // Protect all application API routes with authentication + owner isolation
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    void authMiddleware(req as AuthenticatedRequest, res, next);
  });

  app.get('/api/me', (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: requireUser(req) });
  });

  // ===========================================================================
  // Dashboard (Live Firestore Aggregations)
  // ===========================================================================
  app.get('/api/dashboard', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const stats = await repository.getDashboardStats(user.uid);
      res.json(stats);
    } catch (error) {
      next(error);
    }
  });

  // ===========================================================================
  // Projects
  // ===========================================================================
  app.get('/api/projects', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const projects = await repository.listProjects(user.uid);
      res.json({ projects });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/projects', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const { name, description } = req.body as { name?: string; description?: string };
      if (!name || typeof name !== 'string' || !name.trim()) {
        throw new ValidationError('Project name is required.');
      }
      if (name.trim().length > 120) {
        throw new ValidationError('Project name must be 120 characters or fewer.');
      }
      const desc = typeof description === 'string' ? description.trim() : '';
      if (desc.length > 1000) {
        throw new ValidationError('Project description must be 1,000 characters or fewer.');
      }

      const project = await repository.createProject(user.uid, {
        name: name.trim(),
        description: desc,
      });
      res.status(201).json(project);
    } catch (error) {
      next(error);
    }
  });

  app.get(
    '/api/projects/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const projectId = String(req.params.id ?? '');
        const project = await repository.getProject(user.uid, projectId, true);
        const [documents, sessions] = await Promise.all([
          repository.listDocuments(user.uid, projectId),
          repository.listSessions(user.uid, { projectId }),
        ]);

        const payload: ProjectDetailResponse = {
          project,
          documents,
          sessions,
        };
        res.json(payload);
      } catch (error) {
        next(error);
      }
    }
  );

  app.patch(
    '/api/projects/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const projectId = String(req.params.id ?? '');
        const { name, description } = req.body as { name?: string; description?: string };

        if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
          throw new ValidationError('Project name cannot be empty.');
        }
        if (name !== undefined && name.trim().length > 120) {
          throw new ValidationError('Project name must be 120 characters or fewer.');
        }
        if (description !== undefined && typeof description !== 'string') {
          throw new ValidationError('Project description must be a string.');
        }

        const updated = await repository.updateProject(user.uid, projectId, {
          name,
          description,
        });
        res.json(updated);
      } catch (error) {
        next(error);
      }
    }
  );

  app.delete(
    '/api/projects/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const projectId = String(req.params.id ?? '');
        const { deletedDocuments } = await repository.deleteProject(user.uid, projectId);

        // Remove all private GCS files belonging to the deleted project
        await Promise.all(
          deletedDocuments.map((doc) =>
            storage
              .deleteDocumentArtifacts({
                storagePath: doc.storagePath,
                extractedTextPath: doc.extractedTextPath,
              })
              .catch((err) => {
                console.error(
                  `[ProofLayer GCS] Failed to clean up artifacts for document ${doc.id}:`,
                  err
                );
              })
          )
        );

        res.status(204).end();
      } catch (error) {
        next(error);
      }
    }
  );

  // ===========================================================================
  // Document Library (GCS Private Storage + Firestore Metadata)
  // ===========================================================================
  app.get('/api/documents', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined;

      if (projectId) {
        // Verify ownership of the project when filtering
        await repository.getProject(user.uid, projectId, false);
      }

      const documents = await repository.listDocuments(user.uid, projectId);
      res.json({ documents });
    } catch (error) {
      next(error);
    }
  });

  app.post(
    '/api/documents/upload',
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        if (!req.file) {
          throw new ValidationError('Please select a PDF file to upload.');
        }

        const projectId =
          typeof req.body?.projectId === 'string' ? req.body.projectId.trim() : '';
        if (!projectId) {
          throw new ValidationError('Please select a project for this document.');
        }

        // Ensure the target project exists and belongs to the authenticated user
        const project = await repository.getProject(user.uid, projectId, true);

        const contentSha256 = crypto
          .createHash('sha256')
          .update(req.file.buffer)
          .digest('hex');

        // Deduplicate identical PDF uploads within the same project
        const existing = await repository.findDocumentByHash(
          user.uid,
          projectId,
          contentSha256
        );
        if (existing) {
          const pages = await storage.downloadExtractedPages(existing.extractedTextPath);
          const dedupSummary: DocumentSummary = {
            ...existing,
            projectName: project.name,
            pages,
            deduplicated: true,
          };
          res.status(200).json(dedupSummary);
          return;
        }

        // Extract page-indexed text while preserving 1-indexed PDF page numbers
        const extracted = await extractTextFromPdf(req.file.buffer);
        const documentId = crypto.randomUUID();

        // Store original PDF + extracted page JSON privately in Google Cloud Storage
        const uploadedObjects = await storage.uploadDocumentArtifacts({
          ownerId: user.uid,
          projectId,
          documentId,
          pdfBuffer: req.file.buffer,
          pages: extracted.pages,
        });

        // Save document metadata in Firestore
        const stored = await repository.createDocument({
          id: documentId,
          ownerId: user.uid,
          projectId,
          filename: req.file.originalname,
          fileSizeBytes: req.file.size,
          contentSha256,
          storageBucket: uploadedObjects.bucket,
          storagePath: uploadedObjects.storagePath,
          extractedTextPath: uploadedObjects.extractedTextPath,
          pageCount: extracted.pageCount,
          pagesWithText: extracted.pagesWithText,
          emptyPages: extracted.emptyPages,
          wordCount: extracted.wordCount,
          charCount: extracted.charCount,
          hasExtractableText: extracted.hasExtractableText,
          warning: extracted.warning,
        });

        const summary: DocumentSummary = {
          ...stored,
          projectName: project.name,
          pages: extracted.pages,
          deduplicated: false,
        };
        res.status(201).json(summary);
      } catch (error) {
        next(error);
      }
    }
  );

  app.get(
    '/api/documents/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const docId = String(req.params.id ?? '');
        const metadata = await repository.getDocument(user.uid, docId);
        const pages = await storage.downloadExtractedPages(metadata.extractedTextPath);
        const project = await repository
          .getProject(user.uid, metadata.projectId, false)
          .catch(() => null);

        const summary: DocumentSummary = {
          ...metadata,
          projectName: project?.name ?? metadata.projectName,
          pages,
        };
        res.json(summary);
      } catch (error) {
        next(error);
      }
    }
  );

  app.get(
    '/api/documents/:id/download',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const docId = String(req.params.id ?? '');
        const metadata = await repository.getDocument(user.uid, docId);
        const buffer = await storage.downloadPdfBuffer(metadata.storagePath);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${sanitizeDownloadFilename(metadata.filename)}"`
        );
        res.send(buffer);
      } catch (error) {
        next(error);
      }
    }
  );

  app.delete(
    '/api/documents/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const docId = String(req.params.id ?? '');
        const deleted = await repository.deleteDocument(user.uid, docId);

        await storage.deleteDocumentArtifacts({
          storagePath: deleted.storagePath,
          extractedTextPath: deleted.extractedTextPath,
        });

        res.status(204).end();
      } catch (error) {
        next(error);
      }
    }
  );

  // ===========================================================================
  // Prompt Library
  // ===========================================================================
  app.get('/api/prompts', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const prompts = await repository.listPrompts(user.uid);
      res.json({ prompts });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/prompts', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const { name, description, promptText } = req.body as {
        name?: string;
        description?: string;
        promptText?: string;
      };

      if (!name || typeof name !== 'string' || !name.trim()) {
        throw new ValidationError('Prompt name is required.');
      }
      if (!promptText || typeof promptText !== 'string' || !promptText.trim()) {
        throw new ValidationError('Prompt text is required.');
      }
      if (name.trim().length > 120) {
        throw new ValidationError('Prompt name must be 120 characters or fewer.');
      }
      if (promptText.trim().length > 4000) {
        throw new ValidationError('Prompt text must be 4,000 characters or fewer.');
      }

      const prompt = await repository.createPrompt(user.uid, {
        name: name.trim(),
        description: typeof description === 'string' ? description.trim() : '',
        promptText: promptText.trim(),
      });
      res.status(201).json(prompt);
    } catch (error) {
      next(error);
    }
  });

  app.patch(
    '/api/prompts/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const promptId = String(req.params.id ?? '');
        const { name, description, promptText } = req.body as {
          name?: string;
          description?: string;
          promptText?: string;
        };

        if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
          throw new ValidationError('Prompt name cannot be empty.');
        }
        if (promptText !== undefined && (typeof promptText !== 'string' || !promptText.trim())) {
          throw new ValidationError('Prompt text cannot be empty.');
        }

        const updated = await repository.updatePrompt(user.uid, promptId, {
          name,
          description,
          promptText,
        });
        res.json(updated);
      } catch (error) {
        next(error);
      }
    }
  );

  app.delete(
    '/api/prompts/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const promptId = String(req.params.id ?? '');
        await repository.deletePrompt(user.uid, promptId);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    }
  );

  // ===========================================================================
  // Verification Pipeline + Automatic Session Persistence
  // ===========================================================================
  app.post('/api/verify', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const { documentId, question, statement, mode, savedPromptId } = req.body as {
        documentId?: string;
        question?: string;
        statement?: string;
        mode?: VerificationMode;
        savedPromptId?: string | null;
      };

      if (!documentId || typeof documentId !== 'string') {
        throw new ValidationError('A valid documentId is required.');
      }

      // Verify ownership and load document metadata + extracted pages from GCS
      const docMeta = await repository.getDocument(user.uid, documentId);
      const project = await repository.getProject(user.uid, docMeta.projectId, true);

      if (!docMeta.hasExtractableText) {
        throw new ValidationError(
          'This PDF contains no extractable text. Please upload a PDF with selectable text before running verification.'
        );
      }

      const pages = await storage.downloadExtractedPages(docMeta.extractedTextPath);
      const verifiableDoc: VerifiableDocument = {
        id: docMeta.id,
        filename: docMeta.filename,
        pageCount: docMeta.pageCount,
        pages,
        passages: buildPassages(pages),
      };

      // Resolve optional saved prompt (snapshot exact prompt text verbatim!)
      let resolvedSavedPromptId: string | null = null;
      let resolvedSavedPromptName: string | null = null;
      let savedPromptText: string | null = null;

      if (savedPromptId && typeof savedPromptId === 'string' && savedPromptId.trim()) {
        const prompt = await repository.getPrompt(user.uid, savedPromptId.trim());
        resolvedSavedPromptId = prompt.id;
        resolvedSavedPromptName = prompt.name;
        savedPromptText = prompt.promptText;
      }

      const effectiveMode: VerificationMode =
        mode === 'verify_text' ? 'verify_text' : 'question';

      let answerText = '';
      let resolvedQuestion: string | null = null;
      let exactPromptUsed = '';

      if (effectiveMode === 'question') {
        const rawQuestion = typeof question === 'string' ? question.trim() : '';
        const effectiveQuestion = rawQuestion || savedPromptText || '';

        if (!effectiveQuestion) {
          throw new ValidationError(
            'Please enter a question or select a saved prompt before running verification.'
          );
        }
        if (effectiveQuestion.length > 4000) {
          throw new ValidationError(
            'Question is too long. Please keep questions under 4,000 characters.'
          );
        }

        resolvedQuestion = effectiveQuestion;
        exactPromptUsed = savedPromptText
          ? rawQuestion && rawQuestion !== savedPromptText
            ? `${savedPromptText}\n\nQuestion: ${rawQuestion}`
            : savedPromptText
          : rawQuestion;

        // Step 1: Gemini generates an answer grounded strictly in the PDF
        answerText = await engine.generateGroundedAnswer(
          verifiableDoc,
          resolvedQuestion,
          savedPromptText
        );
      } else {
        if (!statement || typeof statement !== 'string' || !statement.trim()) {
          throw new ValidationError(
            'Please enter an AI-generated answer or statement to verify.'
          );
        }
        answerText = statement.trim();
        if (answerText.length > 6000) {
          throw new ValidationError(
            'Statement is too long. Please keep text under 6,000 characters.'
          );
        }
        exactPromptUsed = savedPromptText
          ? `${savedPromptText}\n\nStatement to verify:\n${answerText}`
          : answerText;
      }

      // Step 2: Gemini extracts individual factual claims
      const extractedClaims = await engine.extractFactualClaims(answerText, resolvedQuestion);

      // Step 3 & 4: Multi-stage keyword/neighbour/exception retrieval + strict verification
      const verifiedClaims = await engine.verifyClaimsAgainstDocument(
        verifiableDoc,
        extractedClaims
      );

      const summary = {
        total: verifiedClaims.length,
        found: verifiedClaims.filter((c) => c.status === 'FOUND').length,
        conflicting: verifiedClaims.filter((c) => c.status === 'CONFLICTING').length,
        notLocated: verifiedClaims.filter((c) => c.status === 'NOT_LOCATED').length,
      };

      // Persist a new verification session automatically in Firestore (never overwrites prior sessions)
      const savedSession = await repository.createSession({
        ownerId: user.uid,
        projectId: docMeta.projectId,
        documentId: docMeta.id,
        documentFilename: docMeta.filename,
        mode: effectiveMode,
        question: resolvedQuestion,
        savedPromptId: resolvedSavedPromptId,
        savedPromptName: resolvedSavedPromptName,
        exactPromptUsed,
        answer: answerText,
        claims: verifiedClaims,
        summary,
        model: getConfiguredModel(),
      });

      const response: VerificationResponse = {
        ...savedSession,
        projectName: project.name,
        processedAt: savedSession.createdAt,
      };

      res.status(201).json(response);
    } catch (error) {
      next(error);
    }
  });

  // ===========================================================================
  // Verification History
  // ===========================================================================
  app.get('/api/sessions', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined;
      const documentId =
        typeof req.query.documentId === 'string' && req.query.documentId.trim()
          ? req.query.documentId.trim()
          : undefined;

      const sessions = await repository.listSessions(user.uid, {
        projectId,
        documentId,
      });
      res.json({ sessions });
    } catch (error) {
      next(error);
    }
  });

  app.get(
    '/api/sessions/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const sessionId = String(req.params.id ?? '');
        const session = await repository.getSession(user.uid, sessionId);
        res.json(session);
      } catch (error) {
        next(error);
      }
    }
  );

  app.delete(
    '/api/sessions/:id',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = requireUser(req);
        const sessionId = String(req.params.id ?? '');
        await repository.deleteSession(user.uid, sessionId);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    }
  );

  // Serve built frontend in production when dist/ exists
  const distDir = path.resolve(__dirname, '../dist');
  const distDirFromCompiled = path.resolve(__dirname, '../../dist');
  const staticDir = fs.existsSync(distDir)
    ? distDir
    : fs.existsSync(distDirFromCompiled)
      ? distDirFromCompiled
      : null;

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  // Unified error handler (never leaks stack traces or API keys)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'PDF exceeds the 25 MB upload limit. Please upload a smaller document.',
        });
        return;
      }
      res.status(400).json({ error: `File upload error: ${err.message}` });
      return;
    }

    if (
      err instanceof PdfExtractionError ||
      err instanceof GeminiServiceError ||
      err instanceof CloudConfigurationError ||
      err instanceof AuthorizationError ||
      err instanceof NotFoundError ||
      err instanceof ValidationError
    ) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }

    console.error('[ProofLayer Server Error]', err);
    res.status(500).json({
      error: 'An unexpected server error occurred. Please try again.',
    });
  });

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const app = createApp();
  app.listen(PORT, () => {
    console.log(
      `ProofLayer server listening on http://localhost:${PORT} (model: ${getConfiguredModel()}, gemini: ${isApiKeyConfigured()}, firestore: ${Boolean(getGcpProjectId())}, gcs: ${Boolean(getGcsBucketName())}, auth: ${getAuthMode()})`
    );
  });
}
