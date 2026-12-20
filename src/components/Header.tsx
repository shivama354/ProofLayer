import { Cloud, LogOut, ShieldCheck, User } from 'lucide-react';
import type { AuthUser, HealthResponse } from '../../shared/types';

interface HeaderProps {
  health: HealthResponse | null;
  user: AuthUser | null;
  onSignOut?: () => void;
}

export function Header({ health, user, onSignOut }: HeaderProps) {
  const cloudReady = Boolean(health?.firestoreConfigured && health?.storageConfigured);

  return (
    <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-900 text-white shadow-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
            <ShieldCheck className="h-5 w-5 text-sky-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-white">
                ProofLayer
              </h1>
              <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-medium text-slate-200 sm:inline-block">
                Evidence Research Platform
              </span>
            </div>
            <p className="hidden truncate text-xs text-slate-300 sm:block">
              Persistent PDF verification powered by Gemini, Firestore &amp; Cloud Storage
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {health && (
            <>
              <div
                className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium md:flex ${
                  cloudReady
                    ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                    : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                }`}
                title={
                  cloudReady
                    ? `Firestore & GCS connected (${health.gcpProjectId ?? ''})`
                    : 'Configure GCP_PROJECT_ID, GCS_BUCKET_NAME, and credentials'
                }
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>{cloudReady ? 'Cloud Connected' : 'Cloud Setup Needed'}</span>
              </div>

              <div
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                  health.apiKeyConfigured
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    health.apiKeyConfigured ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span>{health.apiKeyConfigured ? 'Gemini Ready' : 'API Key Needed'}</span>
              </div>
            </>
          )}

          {user && (
            <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-navy-800/80 px-2.5 py-1 text-xs text-slate-200">
              <User className="h-3.5 w-3.5 text-sky-300" />
              <span className="hidden max-w-[140px] truncate sm:inline">
                {user.authMode === 'dev'
                  ? 'Local Dev'
                  : user.email || user.displayName || user.uid}
              </span>
              {user.authMode === 'firebase' && onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="ml-1 rounded p-0.5 text-slate-300 hover:bg-white/10 hover:text-white"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
