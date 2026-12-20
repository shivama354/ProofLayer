# ProofLayer

**Persistent PDF Evidence Verification Platform powered by Google Gemini, Firestore, Google Cloud Storage, Firebase Auth, and Cloud Run.**

ProofLayer audits individual AI-generated claims against user-uploaded PDF documents—classifying every claim as **FOUND**, **CONFLICTING**, or **NOT LOCATED**, backed by an exact verbatim quotation, verified 1-indexed PDF page number, and concise reasoning.

---

## Why ProofLayer?

Standard RAG and document Q&A tools often overgeneralize, miss legal exceptions or provisos, or fabricate citations. ProofLayer solves this with a multi-stage verification pipeline:

1. **Page-Preserving PDF Extraction** — Extracts selectable text per page using `pdfjs-dist`, preserving 1-indexed PDF page numbers and warning automatically when an uploaded PDF contains no extractable text (e.g., scanned/image-only files).
2. **Document-Grounded Answering & Premise-Aware Claim Extraction** — Uses **Google Gemini (`gemini-4-hydrogen` via `@google/genai` Interactions API)** strictly on the server side to generate grounded answers and decompose them (including closed yes/no factual propositions) into atomic, self-contained claims.
3. **Structural, Neighbour & Exception-Aware Retrieval** — Combines BM25 keyword scoring with hierarchical legal/section heading tracking across page boundaries, Table of Contents deprioritization, sibling-clause neighbour expansion, and dedicated exception/limitation retrieval (`reasonable restrictions`, `provided that`, `subject to`, `notwithstanding`, `nothing in sub-clause...`) to catch contradictions across clauses.
4. **Deterministic Verbatim Anti-Hallucination Guardrail** — Verifies that every displayed quote is a real verbatim substring of the retrieved PDF passage and derives every page number strictly from the indexed PDF, downgrading unverifiable citations to `NOT_LOCATED` rather than inventing evidence.

---

## Core Features

- **Dashboard** — Live metrics computed directly from Firestore (total projects, documents, verification sessions, claims analysed, `FOUND` / `CONFLICTING` / `NOT LOCATED` breakdown, recently accessed projects, and recent sessions).
- **My Projects** — Create, rename, open, and delete persistent research projects containing multiple PDFs and verification sessions.
- **Document Library** — Private PDF storage in Google Cloud Storage with Firestore metadata, SHA-256 duplicate-upload avoidance per project, page-by-page extracted text inspector, authenticated private downloads, and reopening without re-uploading.
- **Prompt Library** — Save, edit, delete, and reuse custom verification prompts. Completed verification sessions preserve an immutable snapshot of the exact prompt used even if the saved prompt is later edited or deleted.
- **Verification History & Session Continuity** — Automatically persists every verification session (question, exact prompt, answer, claims, statuses, quotes, page numbers, reasoning, timestamps) so users can revisit past sessions or continue asking new questions on the same PDF without overwriting previous results.
- **Authentication & Owner Isolation** — Firebase Authentication (`firebase-admin` token verification on every backend route), owner-scoped Firestore Security Rules, and private Cloud Storage objects.

---

## Verification Pipeline

```text
PDF Upload ──▶ Page-Indexed Text Extraction (pdfjs-dist) ──▶ Private GCS + Firestore Metadata
                                                                        │
User Question / Saved Prompt ──▶ Grounded Answer (Gemini 4) ◀───────────┘
                                        │
                                        ▼
                         Atomic Claim Extraction (Gemini 4)
                                        │
                                        ▼
        Multi-Stage Retrieval (BM25 + Section Headings + Neighbours + Exceptions)
                                        │
                                        ▼
             Strict Per-Claim Verification + Verbatim Quote Guardrail
                                        │
                                        ▼
            FOUND  |  CONFLICTING  |  NOT LOCATED  ──▶ Saved in Firestore
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons |
| **Backend** | Node.js, Express, TypeScript, Multer |
| **AI Processing** | Google Gemini API (`@google/genai`, `gemini-4-hydrogen`) |
| **PDF Parsing** | `pdfjs-dist` (page-level text extraction) |
| **Database** | Google Cloud Firestore (Native mode) |
| **File Storage** | Google Cloud Storage (private bucket, uniform access, public access prevention) |
| **Authentication** | Firebase Authentication + `firebase-admin` |
| **Deployment** | Docker + Google Cloud Run + Secret Manager |
| **Testing** | Vitest + `pdf-lib` |

---

## Project Structure

```text
prooflayer/
├── shared/
│   └── types.ts                         # Shared TypeScript interfaces
├── server/
│   ├── index.ts                         # Express API & static bundle server
│   ├── middleware/
│   │   └── auth.ts                      # Firebase Admin ID token & owner auth
│   ├── services/
│   │   ├── cloudConfig.ts               # GCP / Firebase configuration checks
│   │   ├── firestoreRepository.ts       # Firestore CRUD & live dashboard stats
│   │   ├── gcsStorage.ts                # Private GCS PDF & extracted-text storage
│   │   ├── pdfExtractor.ts              # Page-preserving PDF extraction
│   │   ├── retriever.ts                 # BM25 + neighbour + exception retriever
│   │   └── geminiVerifier.ts            # Gemini 4 pipeline & verbatim guardrails
│   ├── pipeline.test.ts                 # PDF, retriever & guardrail tests
│   └── api.test.ts                      # API, persistence & multi-user auth tests
├── src/
│   ├── App.tsx                          # 5-section SaaS shell & auth gate
│   ├── api/                             # Typed API client & Firebase Web Auth
│   └── components/                      # Dashboard, Projects, Library, Prompts, History, Claims
├── firestore.rules                      # Owner-scoped Firestore Security Rules
├── firestore.indexes.json               # Composite Firestore index definitions
├── Dockerfile                           # Multi-stage Cloud Run container
└── .env.example                         # Environment variable template
```

---

## Local Development Setup

### 1. Prerequisites
- Node.js 20+
- A Google Gemini API key (https://aistudio.google.com/apikey)
- A Google Cloud project with **Firestore (Native mode)** and a **private Cloud Storage bucket**

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your values (never commit `.env` or service account JSON files):

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-4-hydrogen
PORT=3001

GCP_PROJECT_ID=your-gcp-project-id
GCS_BUCKET_NAME=prooflayer-pdfs-your-gcp-project-id
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json

# Use AUTH_MODE=firebase for multi-user authentication (required in production)
AUTH_MODE=dev
ALLOW_DEV_AUTH=true
```

### 4. Run Locally
```bash
# Development mode (Vite on http://localhost:5173, Express on http://localhost:3001)
npm run dev

# Production build on http://localhost:3001
npm run build
npm start
```

### 5. Run Automated Tests
```bash
npm test
```

---

## Deploying to Google Cloud Run

1. **Enable APIs & create cloud resources:**
   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com storage.googleapis.com secretmanager.googleapis.com identitytoolkit.googleapis.com
   gcloud firestore databases create --location=us-central1
   gcloud storage buckets create gs://prooflayer-pdfs-YOUR_PROJECT_ID --location=us-central1 --uniform-bucket-level-access --public-access-prevention
   printf '%s' "YOUR_GEMINI_API_KEY" | gcloud secrets create gemini-api-key --data-file=-
   ```

2. **Configure Firebase Authentication & publish `firestore.rules`:**
   - Enable Email/Password (and/or Google) Sign-In in Firebase Console.
   - Publish `firestore.rules` in Firestore Rules.

3. **Deploy container via Cloud Run:**
   ```bash
   gcloud run deploy prooflayer \
     --source . \
     --region us-central1 \
     --allow-unauthenticated \
     --memory 1Gi \
     --timeout 120 \
     --set-env-vars "GCP_PROJECT_ID=YOUR_PROJECT_ID,GCS_BUCKET_NAME=prooflayer-pdfs-YOUR_PROJECT_ID,AUTH_MODE=firebase,GEMINI_MODEL=gemini-4-hydrogen,FIREBASE_WEB_API_KEY=...,FIREBASE_WEB_AUTH_DOMAIN=...,FIREBASE_WEB_PROJECT_ID=...,FIREBASE_WEB_APP_ID=..." \
     --set-secrets "GEMINI_API_KEY=gemini-api-key:latest"
   ```

4. **Authorize your Cloud Run hostname** in Firebase Console under **Authentication → Settings → Authorized domains**.

---

## Security Practices

- All Gemini API, Firestore, and Cloud Storage operations execute strictly on the backend.
- `GEMINI_API_KEY` is injected via Google Secret Manager on Cloud Run and never exposed to browser code.
- Uploaded PDFs are stored in a private GCS bucket with uniform bucket-level access and public access prevention; downloads stream through owner-verified backend endpoints.
- Every project, document, prompt, and verification session is scoped to `ownerId` and enforced both by backend middleware and `firestore.rules`.
