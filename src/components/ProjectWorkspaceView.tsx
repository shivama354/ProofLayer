import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookMarked,
  Clock,
  FileText,
  History,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  DocumentSummary,
  ProjectDetailResponse,
  SavedPrompt,
  VerificationMode,
  VerificationSession,
  VerificationStatus,
} from '../../shared/types';
import {
  ApiClientError,
  deletePdfDocument,
  deleteSession,
  getDocumentSummary,
  getProjectDetail,
  getSessionDetail,
  uploadPdfDocument,
  verifyDocumentClaims,
} from '../api/client';
import { DocumentPanel } from './DocumentPanel';
import { QuestionPanel } from './QuestionPanel';
import { AnswerSection } from './AnswerSection';
import { StatusCards } from './StatusCards';
import { ClaimList } from './ClaimList';
import { ConfirmDialog } from './ConfirmDialog';

interface ProjectWorkspaceViewProps {
  projectId: string;
  initialDocumentId?: string | null;
  initialPrompt?: SavedPrompt | null;
  savedPrompts: SavedPrompt[];
  onBackToProjects: () => void;
  onDataMutated: () => void;
}

export function ProjectWorkspaceView({
  projectId,
  initialDocumentId = null,
  initialPrompt = null,
  savedPrompts,
  onBackToProjects,
  onDataMutated,
}: ProjectWorkspaceViewProps) {
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [loadingProject, setLoadingProject] = useState(true);
  const [projectError, setProjectError] = useState<string | null>(null);

  const [activeDocument, setActiveDocument] = useState<DocumentSummary | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const [mode, setMode] = useState<VerificationMode>('question');
  const [inputValue, setInputValue] = useState(initialPrompt?.promptText ?? '');
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(
    initialPrompt?.id ?? null
  );
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [activeSession, setActiveSession] = useState<VerificationSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [statusFilter, setStatusFilter] = useState<VerificationStatus | 'ALL'>('ALL');
  const [inspectedPage, setInspectedPage] = useState<{ page: number; nonce: number } | null>(
    null
  );

  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadProject = async (targetDocId?: string | null) => {
    setLoadingProject(true);
    setProjectError(null);
    try {
      const data = await getProjectDetail(projectId);
      setDetail(data);

      const docIdToLoad = targetDocId ?? initialDocumentId ?? data.documents[0]?.id ?? null;
      if (docIdToLoad && data.documents.some((d) => d.id === docIdToLoad)) {
        setLoadingDoc(true);
        try {
          const docSummary = await getDocumentSummary(docIdToLoad);
          setActiveDocument(docSummary);
        } finally {
          setLoadingDoc(false);
        }
      } else {
        setActiveDocument(null);
      }
    } catch (err) {
      setProjectError(
        err instanceof ApiClientError ? err.message : 'Failed to load project workspace.'
      );
    } finally {
      setLoadingProject(false);
    }
  };

  useEffect(() => {
    void loadProject(initialDocumentId);
  }, [projectId, initialDocumentId]);

  useEffect(() => {
    if (initialPrompt) {
      setSelectedPromptId(initialPrompt.id);
      setInputValue(initialPrompt.promptText);
      setMode('question');
    }
  }, [initialPrompt]);

  const handleSelectDocument = async (documentId: string) => {
    if (activeDocument?.id === documentId) return;
    setLoadingDoc(true);
    setUploadError(null);
    setUploadNotice(null);
    setVerifyError(null);
    try {
      const summary = await getDocumentSummary(documentId);
      setActiveDocument(summary);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to load document.');
    } finally {
      setLoadingDoc(false);
    }
  };

  const handleUpload = async (file: File) => {
    setIsUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    setVerifyError(null);
    try {
      const summary = await uploadPdfDocument(file, projectId);
      setActiveDocument(summary);
      setActiveSession(null);
      setStatusFilter('ALL');
      if (summary.deduplicated) {
        setUploadNotice(
          `"${summary.filename}" already exists in this project — reopened the stored PDF without creating a duplicate.`
        );
      } else {
        setUploadNotice(`"${summary.filename}" saved privately in Cloud Storage and indexed.`);
      }
      const updated = await getProjectDetail(projectId);
      setDetail(updated);
      onDataMutated();
    } catch (err) {
      setUploadError(
        err instanceof ApiClientError ? err.message : 'Failed to upload PDF document.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleConfirmDeleteDocument = async () => {
    if (!deletingDocId) return;
    setIsDeleting(true);
    try {
      await deletePdfDocument(deletingDocId);
      const updated = await getProjectDetail(projectId);
      setDetail(updated);
      if (activeDocument?.id === deletingDocId) {
        const nextDoc = updated.documents[0];
        if (nextDoc) {
          setActiveDocument(await getDocumentSummary(nextDoc.id));
        } else {
          setActiveDocument(null);
        }
      }
      setDeletingDocId(null);
      onDataMutated();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to delete document.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleVerify = async () => {
    if (!activeDocument || !activeDocument.hasExtractableText) return;
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const response = await verifyDocumentClaims({
        documentId: activeDocument.id,
        mode,
        question: mode === 'question' ? inputValue.trim() : undefined,
        statement: mode === 'verify_text' ? inputValue.trim() : undefined,
        savedPromptId: selectedPromptId,
      });

      setActiveSession(response);
      setStatusFilter('ALL');

      // Refresh project history so the newly saved session appears immediately
      const updated = await getProjectDetail(projectId);
      setDetail(updated);
      onDataMutated();
    } catch (err) {
      setVerifyError(
        err instanceof ApiClientError ? err.message : 'Failed to complete claim verification.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleOpenSavedSession = async (sessionId: string) => {
    setLoadingSession(true);
    setVerifyError(null);
    try {
      const session = await getSessionDetail(sessionId);
      setActiveSession(session);
      setStatusFilter('ALL');
      if (session.documentId !== activeDocument?.id) {
        const docExists = detail?.documents.some((d) => d.id === session.documentId);
        if (docExists) {
          setActiveDocument(await getDocumentSummary(session.documentId));
        }
      }
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Failed to load verification session.');
    } finally {
      setLoadingSession(false);
    }
  };

  const handleConfirmDeleteSession = async () => {
    if (!deletingSessionId) return;
    setIsDeleting(true);
    try {
      await deleteSession(deletingSessionId);
      if (activeSession?.id === deletingSessionId) {
        setActiveSession(null);
      }
      const updated = await getProjectDetail(projectId);
      setDetail(updated);
      setDeletingSessionId(null);
      onDataMutated();
    } finally {
      setIsDeleting(false);
    }
  };

  if (loadingProject) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-20 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-navy-700" />
        <p className="mt-3 text-sm font-medium text-navy-900">Opening project workspace...</p>
        <p className="mt-1 text-xs text-slate-500">
          Restoring stored documents and verification history from Firestore
        </p>
      </div>
    );
  }

  if (projectError || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBackToProjects}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to My Projects
        </button>
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{projectError || 'Project could not be loaded.'}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToProjects}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Projects
          </button>
          <div>
            <h2 className="text-base font-semibold text-navy-900">{detail.project.name}</h2>
            <p className="text-xs text-slate-500">
              {detail.project.description || 'Persistent PDF research & claim verification workspace'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs text-slate-600">
          <span>{detail.documents.length} PDF{detail.documents.length === 1 ? '' : 's'}</span>
          <span>·</span>
          <span>{detail.sessions.length} Session{detail.sessions.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {uploadNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {uploadNotice}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Sidebar: Project Documents + Upload + Project Session History */}
        <aside className="space-y-5 lg:col-span-4">
          {/* Project Documents Switcher */}
          {detail.documents.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-navy-900">
                  Project Documents ({detail.documents.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveDocument(null)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline"
                >
                  <Plus className="h-3 w-3" />
                  Add PDF
                </button>
              </div>
              <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto custom-scrollbar">
                {detail.documents.map((doc) => {
                  const isActive = activeDocument?.id === doc.id;
                  return (
                    <li
                      key={doc.id}
                      className={`flex items-center justify-between gap-2 px-4 py-2.5 text-xs ${
                        isActive ? 'bg-navy-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSelectDocument(doc.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <FileText
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-navy-800' : 'text-slate-400'
                          }`}
                        />
                        <span
                          className={`truncate ${
                            isActive ? 'font-semibold text-navy-900' : 'text-slate-700'
                          }`}
                          title={doc.filename}
                        >
                          {doc.filename}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {doc.pageCount}p
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingDocId(doc.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete document"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {loadingDoc ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-xs text-slate-500 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-navy-700" />
              Loading extracted PDF pages from Cloud Storage...
            </div>
          ) : (
            <DocumentPanel
              document={activeDocument}
              isUploading={isUploading}
              uploadError={uploadError}
              inspectedPage={inspectedPage}
              onUpload={(file) => void handleUpload(file)}
              onRemove={() => {
                if (activeDocument) {
                  setDeletingDocId(activeDocument.id);
                }
              }}
            />
          )}

          {/* Project Verification History List */}
          <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-navy-900">
                <History className="h-3.5 w-3.5 text-navy-600" />
                Project History ({detail.sessions.length})
              </h3>
              {activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSession(null);
                    setStatusFilter('ALL');
                  }}
                  className="text-[11px] font-medium text-navy-700 hover:underline"
                >
                  New Session
                </button>
              )}
            </div>

            {detail.sessions.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">
                No verification sessions in this project yet. Every run is automatically saved here.
              </p>
            ) : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto custom-scrollbar">
                {detail.sessions.map((sess) => {
                  const isSelected = activeSession?.id === sess.id;
                  return (
                    <li
                      key={sess.id}
                      className={`flex items-start justify-between gap-2 px-4 py-3 ${
                        isSelected ? 'bg-navy-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenSavedSession(sess.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="line-clamp-2 text-xs font-medium text-navy-900">
                          {sess.question || sess.exactPromptUsed}
                        </p>
                        <p className="mt-1 truncate text-[11px] text-slate-500">
                          {sess.documentFilename}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                          <span className="text-emerald-700">{sess.summary.found}F</span>
                          <span className="text-rose-700">{sess.summary.conflicting}C</span>
                          <span className="text-amber-700">{sess.summary.notLocated}N</span>
                          <span className="inline-flex items-center gap-0.5 text-slate-400">
                            <Clock className="h-2.5 w-2.5" />
                            {new Date(sess.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingSessionId(sess.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete session"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>

        {/* Right Main Area: Question Input + Active/Saved Verification Results */}
        <div className="space-y-6 lg:col-span-8">
          <QuestionPanel
            document={activeDocument}
            isVerifying={isVerifying}
            mode={mode}
            onModeChange={(nextMode) => {
              setMode(nextMode);
              setVerifyError(null);
            }}
            inputValue={inputValue}
            onInputChange={setInputValue}
            savedPrompts={savedPrompts}
            selectedPromptId={selectedPromptId}
            onSelectPrompt={(prompt) => setSelectedPromptId(prompt?.id ?? null)}
            onSubmit={() => void handleVerify()}
          />

          {verifyError && (
            <div
              role="alert"
              className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                <div>
                  <p className="font-semibold">Verification Failed</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-rose-800">{verifyError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleVerify()}
                disabled={isVerifying || !activeDocument?.hasExtractableText}
                className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          )}

          {loadingSession ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-12 text-xs text-slate-500 shadow-sm">
              <Loader2 className="h-5 w-5 animate-spin text-navy-700" />
              Loading saved verification session...
            </div>
          ) : activeSession ? (
            <div className="space-y-6">
              {activeSession.savedPromptName && (
                <div className="rounded-xl border border-navy-100 bg-navy-50/40 px-4 py-3 text-xs text-navy-900">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <BookMarked className="h-3.5 w-3.5 text-navy-600" />
                    Prompt Snapshot ({activeSession.savedPromptName})
                  </div>
                  <p className="mt-1 text-slate-600 whitespace-pre-wrap">
                    {activeSession.exactPromptUsed}
                  </p>
                </div>
              )}

              <AnswerSection
                mode={activeSession.mode}
                question={activeSession.question}
                answer={activeSession.answer}
                model={activeSession.model}
                processedAt={activeSession.createdAt}
              />

              <StatusCards
                summary={activeSession.summary}
                activeFilter={statusFilter}
                onFilterChange={setStatusFilter}
              />

              <ClaimList
                key={activeSession.id}
                claims={activeSession.claims}
                activeFilter={statusFilter}
                onClearFilter={() => setStatusFilter('ALL')}
                onInspectPage={
                  activeDocument
                    ? (page) =>
                        setInspectedPage((prev) => ({
                          page,
                          nonce: (prev?.nonce ?? 0) + 1,
                        }))
                    : undefined
                }
              />
            </div>
          ) : (
            !isVerifying && (
              <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-navy-50 text-navy-800">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-sm font-semibold text-navy-900">
                  {activeDocument
                    ? `Ready to Verify "${activeDocument.filename}"`
                    : 'Upload or Select a Project Document'}
                </h3>
                <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                  {activeDocument
                    ? 'Ask a question above, apply a saved prompt from your Prompt Library, or open any previous session from Project History on the left. Each new run is saved without overwriting prior results.'
                    : 'Upload a PDF on the left to store it privately in Google Cloud Storage and begin claim-by-claim evidence verification.'}
                </p>
              </section>
            )
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deletingDocId)}
        title="Delete Document?"
        description="This will permanently delete this PDF and its extracted text from Google Cloud Storage and remove its metadata from Firestore."
        confirmLabel="Delete Document"
        isLoading={isDeleting}
        onCancel={() => setDeletingDocId(null)}
        onConfirm={handleConfirmDeleteDocument}
      />

      <ConfirmDialog
        open={Boolean(deletingSessionId)}
        title="Delete Verification Session?"
        description="This will permanently delete this verification session from Firestore."
        confirmLabel="Delete Session"
        isLoading={isDeleting}
        onCancel={() => setDeletingSessionId(null)}
        onConfirm={handleConfirmDeleteSession}
      />
    </div>
  );
}
