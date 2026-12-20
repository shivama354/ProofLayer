import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookMarked,
  Clock,
  FileText,
  History,
  Loader2,
  MessageSquarePlus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  ProjectWithCounts,
  VerificationSession,
  VerificationSessionSummary,
  VerificationStatus,
} from '../../shared/types';
import { AnswerSection } from './AnswerSection';
import { ClaimList } from './ClaimList';
import { StatusCards } from './StatusCards';
import { ConfirmDialog } from './ConfirmDialog';

interface VerificationHistoryViewProps {
  sessions: VerificationSessionSummary[];
  projects: ProjectWithCounts[];
  selectedSession: VerificationSession | null;
  loadingList: boolean;
  loadingDetail: boolean;
  error: string | null;
  onSelectSession: (sessionId: string) => void;
  onClearSelectedSession: () => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onContinueOnDocument: (projectId: string, documentId: string) => void;
}

export function VerificationHistoryView({
  sessions,
  projects,
  selectedSession,
  loadingList,
  loadingDetail,
  error,
  onSelectSession,
  onClearSelectedSession,
  onDeleteSession,
  onContinueOnDocument,
}: VerificationHistoryViewProps) {
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<VerificationStatus | 'ALL'>('ALL');
  const [deleting, setDeleting] = useState<{ id: string; label: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const filteredSessions = sessions.filter((s) => {
    if (projectFilter !== 'ALL' && s.projectId !== projectFilter) return false;
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      (s.question ?? '').toLowerCase().includes(q) ||
      s.exactPromptUsed.toLowerCase().includes(q) ||
      s.documentFilename.toLowerCase().includes(q) ||
      (s.projectName ?? '').toLowerCase().includes(q)
    );
  });

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await onDeleteSession(deleting.id);
      setDeleting(null);
    } finally {
      setIsDeleting(false);
    }
  };

  if (loadingDetail) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-20 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-navy-700" />
        <p className="mt-3 text-sm font-medium text-navy-900">Loading saved verification session...</p>
      </div>
    );
  }

  if (selectedSession) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('ALL');
                onClearSelectedSession();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to History
            </button>
            <div>
              <h2 className="text-base font-semibold text-navy-900">Saved Verification Session</h2>
              <p className="text-xs text-slate-500">
                {selectedSession.projectName ? `${selectedSession.projectName} · ` : ''}
                {selectedSession.documentFilename} ·{' '}
                {new Date(selectedSession.createdAt).toLocaleString()}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onContinueOnDocument(selectedSession.projectId, selectedSession.documentId)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              Ask New Question on Document
            </button>
            <button
              type="button"
              onClick={() =>
                setDeleting({
                  id: selectedSession.id,
                  label: selectedSession.question || selectedSession.documentFilename,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </div>

        {/* Exact Prompt Snapshot Preserved with Session */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-navy-900">
              <BookMarked className="h-4 w-4 text-navy-600" />
              Exact Prompt Preserved for This Session
            </div>
            {selectedSession.savedPromptName && (
              <span className="rounded-full border border-navy-200 bg-navy-50 px-2.5 py-0.5 text-[11px] font-medium text-navy-800">
                From Prompt: {selectedSession.savedPromptName}
              </span>
            )}
          </div>
          <p className="mt-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
            {selectedSession.exactPromptUsed}
          </p>
        </section>

        <AnswerSection
          mode={selectedSession.mode}
          question={selectedSession.question}
          answer={selectedSession.answer}
          model={selectedSession.model}
          processedAt={selectedSession.createdAt}
        />

        <StatusCards
          summary={selectedSession.summary}
          activeFilter={statusFilter}
          onFilterChange={setStatusFilter}
        />

        <ClaimList
          key={selectedSession.id}
          claims={selectedSession.claims}
          activeFilter={statusFilter}
          onClearFilter={() => setStatusFilter('ALL')}
        />

        <ConfirmDialog
          open={Boolean(deleting)}
          title="Delete Verification Session?"
          description="This will permanently remove this verification session and its saved claim evidence from Firestore."
          confirmLabel="Delete Session"
          isLoading={isDeleting}
          onCancel={() => setDeleting(null)}
          onConfirm={handleConfirmDelete}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-navy-900">Verification History</h2>
        <p className="text-xs text-slate-500">
          Every completed verification session is stored automatically in Firestore with its exact
          prompt, answer, claims, verbatim quotes, and PDF page references.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by question, prompt, document, or project..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-600/15"
          />
        </div>

        <select
          aria-label="Filter history by project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-navy-600 focus:outline-none"
        >
          <option value="ALL">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {loadingList && sessions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 shadow-sm">
          <Loader2 className="h-6 w-6 animate-spin text-navy-700" />
          <p className="mt-2.5 text-xs text-slate-500">Loading verification history...</p>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-navy-50 text-navy-700">
            <History className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-navy-900">No Verification Sessions Found</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Run a verification inside any project workspace and it will automatically appear here
            with all evidence preserved.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSessions.map((session) => (
            <article
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow"
            >
              <button
                type="button"
                onClick={() => onSelectSession(session.id)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-sm font-semibold text-navy-900">
                  {session.question || session.exactPromptUsed}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5 text-navy-600" />
                    {session.documentFilename}
                  </span>
                  {session.projectName && <span>Project: {session.projectName}</span>}
                  {session.savedPromptName && (
                    <span className="rounded bg-navy-50 px-1.5 py-0.5 text-[11px] font-medium text-navy-700">
                      Prompt: {session.savedPromptName}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="h-3 w-3" />
                    {new Date(session.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                    {session.summary.found} FOUND
                  </span>
                  <span className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-700">
                    {session.summary.conflicting} CONFLICTING
                  </span>
                  <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-700">
                    {session.summary.notLocated} NOT LOCATED
                  </span>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSession(session.id)}
                  className="rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
                >
                  Open Session
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDeleting({
                      id: session.id,
                      label: session.question || session.documentFilename,
                    })
                  }
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  title="Delete session"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Verification Session?"
        description="This will permanently delete this verification session from Firestore."
        confirmLabel="Delete Session"
        isLoading={isDeleting}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
