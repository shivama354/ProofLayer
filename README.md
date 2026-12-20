# ProofLayer

**AI-Powered PDF Claim Verification & Persistent Document Research Platform built with Google Gemini 4, Firestore, Google Cloud Storage, Firebase Authentication, and Google Cloud Run.**

- **Live Deployment URL:** [https://prooflayer-297840165410.us-central1.run.app/](https://prooflayer-297840165410.us-central1.run.app/)
- **Repository:** [https://github.com/shivama354/ProofLayer](https://github.com/shivama354/ProofLayer)

---

## Project Overview

**ProofLayer** is an evidence verification platform that audits AI-generated answers and user-submitted statements against uploaded PDF documents at the individual claim level. Every extracted factual claim is evaluated strictly against retrieved PDF passages and classified into one of three transparent verification statuses:

- **FOUND** — Directly and unambiguously supported by verbatim document evidence.
- **CONFLICTING** — Directly contradicted by document provisions, numerical values, exceptions, or restricting clauses.
- **NOT LOCATED** — Insufficient evidence in the uploaded PDF to substantiate or contradict the claim.

Each claim displays its classification badge, exact verbatim evidence quotation, verified 1-indexed PDF page number (with one-click page inspection), and concise reasoning.

---

## Problem Statement

Conventional RAG and PDF chat assistants optimize for fluency rather than evidentiary rigor:
1. **Unverified Overgeneralization:** Models frequently omit qualifying provisos, exceptions, or cross-referenced restrictions (for example, stating a right or policy rule is unconditional when a subsequent sub-clause restricts it).
2. **Hallucinated Citations:** Standard LLM responses can paraphrase quotes or invent plausible-sounding page numbers.
3. **Conflating Absence with Contradiction:** Naive fact-checkers often confuse unmentioned topics with direct contradictions, or rely on pre-trained world knowledge instead of the uploaded source file.
4. **Ephemeral Sessions:** Single-turn chat tools lose uploaded documents, reusable audit prompts, and verification trails upon refresh.

ProofLayer addresses these gaps by pairing multi-stage structural & exception-aware PDF retrieval with Gemini 4 structured evaluation, deterministic verbatim quote guardrails, and persistent Google Cloud storage.

---

## Features

- **Research Dashboard:** Live metrics aggregated from Google Cloud Firestore (total projects, uploaded documents, verification sessions, claims analysed, `FOUND` / `CONFLICTING` / `NOT LOCATED` distribution, recently accessed projects, and recent sessions).
- **My Projects:** Create, rename, open, and delete persistent research workspaces grouping multiple PDFs and verification runs.
- **Document Library:** Private PDF storage in Google Cloud Storage with Firestore metadata, SHA-256 duplicate-upload prevention per project, scanned/no-text PDF warnings, interactive page-by-page extracted text inspector, and authenticated private PDF downloads.
- **Dual Verification Modes:**
  - **Ask Document:** Generates a strictly document-grounded answer via Gemini 4, decomposes claims (including closed yes/no factual propositions), and verifies every claim against the PDF.
  - **Verify Text:** Evaluates any existing AI-generated summary or list of claims directly against the uploaded PDF.
- **Prompt Library:** Create, edit, delete, and reuse custom verification prompts. Completed verification sessions preserve an immutable snapshot of `exactPromptUsed` even if the saved prompt is edited or deleted later.
- **Verification History & Session Continuity:** Automatically saves every verification session without overwriting prior runs; reopen historical results or continue asking new questions on the same PDF across browser restarts and redeployments.
- **Multi-User Security:** Firebase Authentication (`firebase-admin` ID token verification on every protected API request), strict `ownerId` isolation, Firestore Security Rules, and private Cloud Storage buckets.

---

## Actual Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                        React 19 + TypeScript + Tailwind                      │
│   Dashboard │ My Projects │ Document Library │ Prompt Library │ History      │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ HTTPS + Bearer Firebase ID Token
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Node.js + Express Backend (Cloud Run)                    │
│  • Auth Middleware (firebase-admin ID token check + ownerId enforcement)     │
│  • PDF Extractor (pdfjs-dist page-preserving text + empty-page detection)    │
│  • Hybrid Retriever (BM25 + section headings + neighbours + exceptions)      │
│  • Gemini Verifier (@google/genai Interactions API + verbatim guardrails)    │
└───────────┬──────────────────────────┬───────────────────────────┬───────────┘
            │                          │                           │
            ▼                          ▼                           ▼
┌───────────────────────┐  ┌───────────────────────┐  ┌────────────────────────┐
│ Google Gemini 4 API   │  │ Google Cloud Firestore│  │ Google Cloud Storage   │
│ (gemini-4-hydrogen)   │  │ projects, documents,  │  │ Private original PDFs  │
│ Grounded QA, Claim    │  │ prompts,              │  │ & extracted-pages.json │
│ Extraction & Verify   │  │ verificationSessions  │  │ (uniform private ACL)  │
└───────────────────────┘  └───────────────────────┘  └────────────────────────┘
```

---

## Technology Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS, Lucide Icons |
| **Backend** | Node.js, Express 4, TypeScript, Multer |
| **AI Model & SDK** | Google Gemini API (`@google/genai` v3.12+, default `gemini-4-hydrogen`) |
| **PDF Processing** | `pdfjs-dist` v5 (page-by-page selectable text extraction) |
| **Database** | Google Cloud Firestore (Native mode) |
| **Object Storage** | Google Cloud Storage (private bucket, public access prevention) |
| **Authentication** | Firebase Authentication (`firebase` client + `firebase-admin` server) |
| **Deployment** | Docker (multi-stage Node 22 Alpine) + Google Cloud Run + Secret Manager |
| **Testing** | Vitest + `pdf-lib` |

---

## How It Works

1. **Upload & Index:** When a user uploads a PDF (`POST /api/documents/upload`), the backend validates the `%PDF-` header and file size (≤25 MB), computes a SHA-256 hash to prevent duplicate uploads in the same project, extracts selectable text page-by-page (`1..N`), stores `original.pdf` and `extracted-pages.json` privately in Google Cloud Storage, and writes metadata to Firestore.
2. **Grounded Answer & Claim Decomposition:** On `POST /api/verify`, Gemini (`gemini-4-hydrogen`) generates an answer grounded strictly in the PDF pages (in *Ask Document* mode) and extracts up to 15 atomic, self-contained factual claims via structured JSON output—preserving qualifiers, conditions, and closed yes/no question premises.
3. **Structural, Neighbour & Exception Retrieval:** For each claim, `retriever.ts` scores passages with BM25, boosts hierarchical section/article references, penalizes Table of Contents lines, expands top anchors to sequential cross-page neighbours, and runs an exception/limitation pass (`provided that`, `subject to`, `reasonable restrictions`, `nothing in...`, `shall not exceed`).
4. **Multi-Passage Verification & Verbatim Guardrail:** Gemini evaluates each claim across all retrieved passages (`thinking_level: 'medium'`) using strict anti-external-knowledge instructions. `enforceVerbatimEvidence()` then deterministically verifies that the returned quote exists verbatim inside the retrieved PDF passage and derives `pageNumber` strictly from the verified passage metadata—downgrading unverifiable citations to `NOT_LOCATED`.
5. **Session Persistence:** The completed verification session (including `exactPromptUsed`, answer, claims, quotes, page numbers, and reasoning) is persisted to Firestore and reflected immediately in Dashboard metrics and Verification History.

---

## Installation & Local Development

### Prerequisites
- **Node.js** v20+ and **npm**
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)
- A **Google Cloud project** with **Firestore (Native mode)** and a **private Cloud Storage bucket**

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/shivama354/ProofLayer.git
cd ProofLayer
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your server-side configuration:
```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Server-side Google Gemini API key (never exposed to browser) |
| `GEMINI_MODEL` | No | Gemini model ID (defaults to `gemini-4-hydrogen`) |
| `PORT` | No | Backend HTTP port (defaults to `3001`; Cloud Run sets `8080`) |
| `GCP_PROJECT_ID` | Yes | Google Cloud project ID hosting Firestore & Cloud Storage |
| `GCS_BUCKET_NAME` | Yes | Private Google Cloud Storage bucket name for PDFs |
| `FIRESTORE_DATABASE_ID` | No | Firestore database ID (defaults to `(default)`) |
| `GOOGLE_APPLICATION_CREDENTIALS` | Local only | Path to local service account JSON key (omit on Cloud Run) |
| `AUTH_MODE` | Yes | `firebase` for multi-user auth (required in prod) or `dev` locally |
| `ALLOW_DEV_AUTH` | Local only | Set `true` with `AUTH_MODE=dev` for single-user local dev (blocked on Cloud Run) |
| `FIREBASE_WEB_API_KEY` | Firebase mode | Firebase Web App API key |
| `FIREBASE_WEB_AUTH_DOMAIN` | Firebase mode | Firebase Web App Auth domain |
| `FIREBASE_WEB_PROJECT_ID` | Firebase mode | Firebase project ID |
| `FIREBASE_WEB_APP_ID` | Firebase mode | Firebase Web App ID |

### 3. Start Local Development Servers
```bash
# Runs Express API on http://localhost:3001 and Vite UI on http://localhost:5173
npm run dev
```

Or build and run the single-port production bundle locally:
```bash
npm run build
npm start
# Open http://localhost:3001
```

### 4. Run Automated Tests
```bash
npm test
```

---

## Sample Demonstration Dataset (`examples/`)

A complete, reproducible 4-page enterprise policy PDF and 5-claim benchmark are included in [`examples/`](./examples):

- [`examples/nexus-cloud-security-policy.pdf`](./examples/nexus-cloud-security-policy.pdf) — 4-page *Nexus Cloud Systems Enterprise Governance Policy (v2.4)* covering MFA/key rotation (Page 1), domestic hybrid work + international remote work restrictions (Page 2), 4-hour incident escalation + 7-year audit log retention (Page 3), and sustainability/commuter benefits (Page 4).
- [`examples/sample-claims.md`](./examples/sample-claims.md) — 5 ready-to-paste test claims covering `FOUND` (2), `CONFLICTING` (2, including a cross-clause proviso contradiction), and `NOT LOCATED` (1).
- [`examples/expected-results.md`](./examples/expected-results.md) — Validated expected statuses, exact PDF page numbers, and verbatim quotations.
- [`examples/generate-sample-pdf.mjs`](./examples/generate-sample-pdf.mjs) — Deterministic script to regenerate the sample PDF (`node examples/generate-sample-pdf.mjs`).

### Running the Demo
1. Open ProofLayer, create a project in **My Projects**, and upload `examples/nexus-cloud-security-policy.pdf`.
2. Switch to **Verify Text** mode, paste the 5 claims from `examples/sample-claims.md`, and click **Verify Claims**.
3. Compare the resulting `2 FOUND`, `2 CONFLICTING`, and `1 NOT LOCATED` cards (and click any `Page N` badge to inspect the raw extracted page text) against `examples/expected-results.md`.

---

## Screenshots (Live Google Cloud Run Deployment)

Captured directly from the live production deployment at [https://prooflayer-297840165410.us-central1.run.app/](https://prooflayer-297840165410.us-central1.run.app/) evaluating a **402-page Constitution of India PDF (2.51 MB)**:

### 1. Secure Multi-User Authentication Gate (Firebase Auth)
Users sign in or register via Email/Password or Google Sign-In before accessing private workspaces. Every backend API request verifies the Firebase ID token via `firebase-admin` and enforces `ownerId` isolation.

![Firebase Authentication Gate](./docs/screenshots/01-firebase-authentication.png)

---

### 2. Live Firestore Research Dashboard
Real-time workspace telemetry aggregated directly from Google Cloud Firestore (`Cloud Connected` and `Gemini Ready` active), displaying total projects, uploaded documents, verification sessions, claim distribution (`FOUND`, `CONFLICTING`, `NOT LOCATED`), recently accessed projects, and recent verification runs.

![Research Dashboard](./docs/screenshots/02-research-dashboard.png)

---

### 3. My Projects — Persistent Research Workspaces
Organizes related PDFs and verification trails into persistent project workspaces stored in Firestore, tracking document counts, session counts, and last-accessed timestamps.

![My Projects](./docs/screenshots/03-my-projects.png)

---

### 4. Document Library — Private Google Cloud Storage Hosting
Demonstrates a **402-page (2.51 MB)** *Constitution of India* PDF stored privately in Google Cloud Storage (`Private GCS`) with Firestore metadata, SHA-256 duplicate-upload prevention, authenticated private download, and instant reopening without re-uploading.

![Document Library](./docs/screenshots/04-document-library.png)

---

### 5. Prompt Library — Reusable Verification Prompts
Allows researchers to save, edit, and reuse standardized audit prompts in Firestore while preserving an immutable snapshot of `exactPromptUsed` inside every completed verification session.

![Prompt Library](./docs/screenshots/05-prompt-library.png)

---

### 6. Verification History — Auditable Session Trail
Searchable, project-filterable archive of all completed verification sessions stored automatically in Firestore with claim outcome badges (`FOUND`, `CONFLICTING`, `NOT LOCATED`) and one-click session restoration.

![Verification History](./docs/screenshots/06-verification-history.png)

---

### 7. Grounded Q&A & Page-Verified Evidence (Article 21A — Right to Education)
Shows `gemini-4-hydrogen` answering *"what is right to eduaction"* strictly from the 402-page PDF, preserving the exact prompt snapshot and verifying Claim #1 (`Article 21A`) as **`FOUND` on PDF `Page 42`**.

![Article 21A Verification Session](./docs/screenshots/07-session-article-21a-verification.png)

---

### 8. Multi-Claim Constitutional Verification (Article 54 — Presidential Election)
Evaluates *"Article 54 specifies that the President is elected by an electoral college, not directly by citizens"*, displaying the grounded `gemini-4-hydrogen` breakdown, interactive status filter cards, and Claim #1 verified as **`FOUND` on PDF `Page 57`** (`Passage P57-7`) with transparent passage-level reasoning.

![Article 54 Verification Session](./docs/screenshots/08-session-article-54-verification.png)

---

## Limitations & Future Improvements

- **Scanned / Image-Only PDFs:** ProofLayer currently extracts embedded selectable text via `pdfjs-dist` and warns when a PDF has no text layer; adding OCR / multimodal Gemini page-vision fallback will unlock scanned archival PDFs.
- **Lexical + Structural Retrieval:** Evidence retrieval currently uses deterministic BM25 + section-heading/neighbour/exception heuristics rather than dense vector embeddings; combining `gemini-embedding-2` semantic vectors with the current structural/exception retriever will improve recall on heavily paraphrased terminology.
- **Inline PDF Canvas Highlighting:** Clicking a `Page N` badge currently opens the extracted text inspector to that exact page; rendering a visual PDF canvas with bounding-box text highlights is a natural next step.
- **Exportable Audit Reports:** Adding one-click PDF/CSV compliance report exports stored alongside source documents in Cloud Storage.
