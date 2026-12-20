import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  FolderKanban,
  HelpCircle,
  History,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import type { DashboardStats } from '../../shared/types';

interface DashboardViewProps {
  stats: DashboardStats | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onNavigateProjects: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenSession: (sessionId: string) => void;
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DashboardView({
  stats,
  loading,
  error,
  onRefresh,
  onNavigateProjects,
  onOpenProject,
  onOpenSession,
}: DashboardViewProps) {
  if (loading && !stats) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-20 text-center shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-navy-700" />
        <p className="mt-3 text-sm font-medium text-navy-900">Loading workspace metrics...</p>
        <p className="mt-1 text-xs text-slate-500">Fetching live statistics from Firestore</p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900 shadow-sm"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="font-semibold">Unable to Load Dashboard</p>
            <p className="mt-1 text-xs leading-relaxed text-rose-800">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  const data: DashboardStats = stats ?? {
    totalProjects: 0,
    totalDocuments: 0,
    totalSessions: 0,
    totalClaims: 0,
    foundClaims: 0,
    conflictingClaims: 0,
    notLocatedClaims: 0,
    recentProjects: [],
    recentSessions: [],
  };

  const pct = (count: number) =>
    data.totalClaims > 0 ? Math.round((count / data.totalClaims) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy-900">Research Dashboard</h2>
          <p className="text-xs text-slate-500">
            Live overview of your persisted projects, PDFs, and verified claims from Firestore.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onNavigateProjects}
            className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </button>
        </div>
      </div>

      {/* Primary KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Projects</span>
            <FolderKanban className="h-4 w-4 text-navy-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900">{data.totalProjects}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Uploaded Documents</span>
            <FileText className="h-4 w-4 text-navy-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900">{data.totalDocuments}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Verification Sessions</span>
            <History className="h-4 w-4 text-navy-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900">{data.totalSessions}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Claims Analysed</span>
            <Layers className="h-4 w-4 text-navy-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900">{data.totalClaims}</p>
        </div>
      </div>

      {/* Claim Verification Outcomes */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-emerald-700">FOUND CLAIMS</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-navy-900">{data.foundClaims}</span>
            <span className="font-mono text-xs text-slate-500">{pct(data.foundClaims)}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct(data.foundClaims)}%` }} />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-rose-700">CONFLICTING CLAIMS</span>
            <XCircle className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-navy-900">{data.conflictingClaims}</span>
            <span className="font-mono text-xs text-slate-500">{pct(data.conflictingClaims)}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-rose-500" style={{ width: `${pct(data.conflictingClaims)}%` }} />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-amber-700">NOT LOCATED CLAIMS</span>
            <HelpCircle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold text-navy-900">{data.notLocatedClaims}</span>
            <span className="font-mono text-xs text-slate-500">{pct(data.notLocatedClaims)}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-amber-500" style={{ width: `${pct(data.notLocatedClaims)}%` }} />
          </div>
        </div>
      </div>

      {/* Recent Projects & Recent Sessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h3 className="text-sm font-semibold text-navy-900">Recently Accessed Projects</h3>
            <button
              type="button"
              onClick={onNavigateProjects}
              className="text-xs font-medium text-navy-700 hover:underline"
            >
              View all
            </button>
          </div>

          {data.recentProjects.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-xs text-slate-500">
                No projects yet. Create your first project to organize PDFs and verification sessions.
              </p>
              <button
                type="button"
                onClick={onNavigateProjects}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Project
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recentProjects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-navy-900">{project.name}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {project.documentCount} doc{project.documentCount === 1 ? '' : 's'} ·{' '}
                        {project.sessionCount} session{project.sessionCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
                      <Clock className="h-3.5 w-3.5" />
                      <span>{formatRelativeDate(project.lastAccessedAt)}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-navy-600" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-4">
            <h3 className="text-sm font-semibold text-navy-900">
              Recently Completed Verification Sessions
            </h3>
          </div>

          {data.recentSessions.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-xs text-slate-500">
                No completed verification sessions yet. Open a project, upload a PDF, and run your
                first claim verification.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recentSessions.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    onClick={() => onOpenSession(session.id)}
                    className="flex w-full items-start justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-navy-900">
                        {session.question || session.exactPromptUsed}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {session.projectName ? `${session.projectName} · ` : ''}
                        {session.documentFilename}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                          {session.summary.found} FOUND
                        </span>
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                          {session.summary.conflicting} CONFLICTING
                        </span>
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
                          {session.summary.notLocated} NOT LOCATED
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatRelativeDate(session.createdAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
