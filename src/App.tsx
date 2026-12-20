import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  FileText,
  FolderKanban,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
} from 'lucide-react';
import type {
  AuthUser,
  DashboardStats,
  HealthResponse,
  ProjectWithCounts,
  SavedPrompt,
  StoredDocumentMetadata,
  VerificationSession,
  VerificationSessionSummary,
} from '../shared/types';
import {
  ApiClientError,
  createProject,
  createPrompt,
  deletePdfDocument,
  deleteProject,
  deletePrompt,
  deleteSession,
  fetchCurrentUser,
  fetchDashboard,
  fetchHealth,
  getSessionDetail,
  listDocuments,
  listProjects,
  listPrompts,
  listSessions,
  updateProject,
  updatePrompt,
  uploadPdfDocument,
} from './api/client';
import { signOutFirebase, subscribeFirebaseUser } from './api/firebaseAuth';
import { Header } from './components/Header';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { ProjectsView } from './components/ProjectsView';
import { ProjectWorkspaceView } from './components/ProjectWorkspaceView';
import { DocumentLibraryView } from './components/DocumentLibraryView';
import { PromptLibraryView } from './components/PromptLibraryView';
import { VerificationHistoryView } from './components/VerificationHistoryView';

type NavSection = 'dashboard' | 'projects' | 'documents' | 'prompts' | 'history';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  Icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'projects', label: 'My Projects', Icon: FolderKanban },
  { id: 'documents', label: 'Document Library', Icon: FileText },
  { id: 'prompts', label: 'Prompt Library', Icon: BookMarked },
  { id: 'history', label: 'Verification History', Icon: History },
];

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoaded, setHealthLoaded] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseSignedIn, setFirebaseSignedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [openDocumentId, setOpenDocumentId] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<SavedPrompt | null>(null);

  // Live Firestore-backed state
  const [dashboard, setDashboard] = useState<DashboardStats | null>(null);
  const [projects, setProjects] = useState<ProjectWithCounts[]>([]);
  const [documents, setDocuments] = useState<StoredDocumentMetadata[]>([]);
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [sessions, setSessions] = useState<VerificationSessionSummary[]>([]);
  const [selectedSession, setSelectedSession] = useState<VerificationSession | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [loadingSessionDetail, setLoadingSessionDetail] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null))
      .finally(() => setHealthLoaded(true));
  }, []);

  // Wire Firebase Authentication when authMode === 'firebase'
  useEffect(() => {
    if (!healthLoaded) return;

    if (health?.authMode === 'firebase' && health.firebaseClientConfig) {
      const unsubscribe = subscribeFirebaseUser(health.firebaseClientConfig, (fbUser) => {
        setFirebaseSignedIn(Boolean(fbUser));
        setAuthReady(true);
      });
      return unsubscribe;
    }

    setAuthReady(true);
  }, [healthLoaded, health]);

  const canQueryBackend = Boolean(
    healthLoaded &&
      authReady &&
      health &&
      health.firestoreConfigured &&
      health.storageConfigured &&
      (health.authMode === 'dev' || (health.authMode === 'firebase' && firebaseSignedIn))
  );

  const refreshAllData = useCallback(async () => {
    if (!canQueryBackend) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [meRes, dashRes, projRes, docsRes, promptsRes, sessRes] = await Promise.all([
        fetchCurrentUser(),
        fetchDashboard(),
        listProjects(),
        listDocuments(),
        listPrompts(),
        listSessions(),
      ]);
      setCurrentUser(meRes.user);
      setDashboard(dashRes);
      setProjects(projRes);
      setDocuments(docsRes);
      setPrompts(promptsRes);
      setSessions(sessRes);
    } catch (err) {
      setDataError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load data from Firestore. Verify your Google Cloud configuration.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [canQueryBackend]);

  useEffect(() => {
    if (canQueryBackend) {
      void refreshAllData();
    }
  }, [canQueryBackend, refreshAllData]);

  const handleOpenProject = (projectId: string, documentId?: string | null) => {
    setOpenProjectId(projectId);
    setOpenDocumentId(documentId ?? null);
    setActiveNav('projects');
  };

  const handleOpenHistorySession = async (sessionId: string) => {
    setActiveNav('history');
    setOpenProjectId(null);
    setLoadingSessionDetail(true);
    setDataError(null);
    try {
      const detail = await getSessionDetail(sessionId);
      setSelectedSession(detail);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to load session.');
    } finally {
      setLoadingSessionDetail(false);
    }
  };

  const handleUsePromptFromLibrary = (prompt: SavedPrompt) => {
    setPendingPrompt(prompt);
    if (openProjectId) {
      setActiveNav('projects');
    } else if (projects.length > 0) {
      setOpenProjectId(projects[0].id);
      setOpenDocumentId(null);
      setActiveNav('projects');
    } else {
      setActiveNav('projects');
    }
  };

  // Show Firebase Auth screen when Firebase mode is enabled and user is not signed in
  if (
    healthLoaded &&
    authReady &&
    health?.authMode === 'firebase' &&
    health.firebaseClientConfig &&
    !firebaseSignedIn
  ) {
    return <AuthGate config={health.firebaseClientConfig} />;
  }

  if (!healthLoaded || !authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA]">
        <div className="flex items-center gap-2.5 text-sm text-navy-900">
          <Loader2 className="h-5 w-5 animate-spin text-navy-700" />
          Initializing ProofLayer...
        </div>
      </div>
    );
  }

  const cloudMissing = Boolean(health && health.missingSetup.length > 0);

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F7FA]">
      <Header
        health={health}
        user={currentUser}
        onSignOut={
          health?.authMode === 'firebase'
            ? () => {
                void signOutFirebase();
                setCurrentUser(null);
              }
            : undefined
        }
      />

      {/* Primary 5-Section Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="border-b border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,30,58,0.03)]"
      >
        <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 sm:px-6 lg:px-8">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeNav === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveNav(id);
                  if (id !== 'projects') {
                    setOpenProjectId(null);
                  } else {
                    setOpenProjectId(null);
                  }
                  if (id !== 'history') {
                    setSelectedSession(null);
                  }
                }}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-navy-900 text-navy-900'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-navy-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {/* Missing Gemini API Key Banner */}
        {health && !health.apiKeyConfigured && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-xs text-amber-900 shadow-sm"
          >
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Server Gemini API Key Not Configured</p>
              <p className="mt-0.5 text-amber-800">
                Set <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">GEMINI_API_KEY</code>{' '}
                in your server-side <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">.env</code>{' '}
                file and restart the server to run AI claim verifications.
              </p>
            </div>
          </div>
        )}

        {/* Honest Google Cloud Setup Notice (never fakes persistence or hardcodes dashboard stats) */}
        {cloudMissing && health && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="space-y-1.5">
                <p className="font-semibold">
                  Google Cloud Persistence Configuration Required
                </p>
                <p className="text-amber-900">
                  ProofLayer stores projects, prompts, PDFs, and verification sessions in Google
                  Cloud Firestore and private Google Cloud Storage (never localStorage or mock data).
                  Complete the following server-side setup in{' '}
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">.env</code> and
                  restart:
                </p>
                <ul className="list-disc space-y-1 pl-5 text-amber-900">
                  {health.missingSetup.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Route Views */}
        {activeNav === 'dashboard' && (
          <DashboardView
            stats={dashboard}
            loading={loadingData}
            error={dataError}
            onRefresh={() => void refreshAllData()}
            onNavigateProjects={() => {
              setOpenProjectId(null);
              setActiveNav('projects');
            }}
            onOpenProject={(id) => handleOpenProject(id)}
            onOpenSession={(id) => void handleOpenHistorySession(id)}
          />
        )}

        {activeNav === 'projects' &&
          (openProjectId ? (
            <ProjectWorkspaceView
              projectId={openProjectId}
              initialDocumentId={openDocumentId}
              initialPrompt={pendingPrompt}
              savedPrompts={prompts}
              onBackToProjects={() => {
                setOpenProjectId(null);
                setOpenDocumentId(null);
                setPendingPrompt(null);
                void refreshAllData();
              }}
              onDataMutated={() => void refreshAllData()}
            />
          ) : (
            <ProjectsView
              projects={projects}
              loading={loadingData}
              error={dataError}
              onCreateProject={async (input) => {
                const created = await createProject(input);
                await refreshAllData();
                handleOpenProject(created.id);
              }}
              onRenameProject={async (id, input) => {
                await updateProject(id, input);
                await refreshAllData();
              }}
              onDeleteProject={async (id) => {
                await deleteProject(id);
                await refreshAllData();
              }}
              onOpenProject={(id) => handleOpenProject(id)}
            />
          ))}

        {activeNav === 'documents' && (
          <DocumentLibraryView
            documents={documents}
            projects={projects}
            loading={loadingData}
            error={dataError}
            onUploadDocument={async (file, projectId) => {
              const res = await uploadPdfDocument(file, projectId);
              await refreshAllData();
              return { deduplicated: res.deduplicated };
            }}
            onDeleteDocument={async (docId) => {
              await deletePdfDocument(docId);
              await refreshAllData();
            }}
            onOpenDocumentInProject={(projectId, documentId) =>
              handleOpenProject(projectId, documentId)
            }
          />
        )}

        {activeNav === 'prompts' && (
          <PromptLibraryView
            prompts={prompts}
            loading={loadingData}
            error={dataError}
            onCreatePrompt={async (input) => {
              await createPrompt(input);
              await refreshAllData();
            }}
            onUpdatePrompt={async (id, input) => {
              await updatePrompt(id, input);
              await refreshAllData();
            }}
            onDeletePrompt={async (id) => {
              await deletePrompt(id);
              await refreshAllData();
            }}
            onUsePrompt={handleUsePromptFromLibrary}
          />
        )}

        {activeNav === 'history' && (
          <VerificationHistoryView
            sessions={sessions}
            projects={projects}
            selectedSession={selectedSession}
            loadingList={loadingData}
            loadingDetail={loadingSessionDetail}
            error={dataError}
            onSelectSession={(id) => void handleOpenHistorySession(id)}
            onClearSelectedSession={() => setSelectedSession(null)}
            onDeleteSession={async (id) => {
              await deleteSession(id);
              if (selectedSession?.id === id) setSelectedSession(null);
              await refreshAllData();
            }}
            onContinueOnDocument={(projectId, documentId) => {
              setSelectedSession(null);
              handleOpenProject(projectId, documentId);
            }}
          />
        )}
      </main>
    </div>
  );
}

export default App;
