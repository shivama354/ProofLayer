export type VerificationStatus = 'FOUND' | 'CONFLICTING' | 'NOT_LOCATED';

export type VerificationMode = 'question' | 'verify_text';

export type AuthMode = 'firebase' | 'dev' | 'unconfigured';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  authMode: 'firebase' | 'dev';
}

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  charCount: number;
  wordCount: number;
}

export interface Passage {
  id: string;
  pageNumber: number;
  text: string;
  indexOnPage: number;
  globalIndex: number;
  sectionRef?: string | null;
}

export interface RetrievedPassage {
  passageId: string;
  pageNumber: number;
  text: string;
  score: number;
  matchedKeywords: string[];
  retrievalSource?: 'keyword' | 'neighbor' | 'exception';
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface ProjectWithCounts extends Project {
  documentCount: number;
  sessionCount: number;
}

export interface StoredDocumentMetadata {
  id: string;
  ownerId: string;
  projectId: string;
  projectName?: string;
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
  uploadedAt: string;
  updatedAt: string;
}

export interface DocumentSummary extends StoredDocumentMetadata {
  pages: ExtractedPage[];
  deduplicated?: boolean;
}

export interface SavedPrompt {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  promptText: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimVerificationResult {
  id: string;
  claim: string;
  status: VerificationStatus;
  quote: string | null;
  pageNumber: number | null;
  reasoning: string;
  retrievedPassages: RetrievedPassage[];
}

export interface VerificationSummaryCounts {
  total: number;
  found: number;
  conflicting: number;
  notLocated: number;
}

export interface VerificationSession {
  id: string;
  ownerId: string;
  projectId: string;
  projectName?: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface VerificationSessionSummary {
  id: string;
  ownerId: string;
  projectId: string;
  projectName?: string;
  documentId: string;
  documentFilename: string;
  mode: VerificationMode;
  question: string | null;
  savedPromptId: string | null;
  savedPromptName: string | null;
  exactPromptUsed: string;
  summary: VerificationSummaryCounts;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationResponse extends VerificationSession {
  processedAt: string;
}

export interface ProjectDetailResponse {
  project: ProjectWithCounts;
  documents: StoredDocumentMetadata[];
  sessions: VerificationSessionSummary[];
}

export interface DashboardStats {
  totalProjects: number;
  totalDocuments: number;
  totalSessions: number;
  totalClaims: number;
  foundClaims: number;
  conflictingClaims: number;
  notLocatedClaims: number;
  recentProjects: ProjectWithCounts[];
  recentSessions: VerificationSessionSummary[];
}

export interface HealthResponse {
  ok: boolean;
  apiKeyConfigured: boolean;
  model: string;
  firestoreConfigured: boolean;
  storageConfigured: boolean;
  gcpProjectId: string | null;
  gcsBucketName: string | null;
  authMode: AuthMode;
  firebaseClientConfig: FirebaseClientConfig | null;
  missingSetup: string[];
}
