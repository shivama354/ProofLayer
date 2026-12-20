import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Download,
  FileText,
  Loader2,
  Lock,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ProjectWithCounts, StoredDocumentMetadata } from '../../shared/types';
import { downloadDocumentPdf } from '../api/client';
import { ConfirmDialog } from './ConfirmDialog';

interface DocumentLibraryViewProps {
  documents: StoredDocumentMetadata[];
  projects: ProjectWithCounts[];
  loading: boolean;
  error: string | null;
  onUploadDocument: (file: File, projectId: string) => Promise<{ deduplicated?: boolean }>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onOpenDocumentInProject: (projectId: string, documentId: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentLibraryView({
  documents,
  projects,
  loading,
  error,
  onUploadDocument,
  onDeleteDocument,
  onOpenDocumentInProject,
}: DocumentLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [filterProjectId, setFilterProjectId] = useState<string>('ALL');
  const [uploadProjectId, setUploadProjectId] = useState<string>(projects[0]?.id ?? '');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<StoredDocumentMetadata | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const effectiveUploadProjectId = uploadProjectId || projects[0]?.id || '';

  const filteredDocs =
    filterProjectId === 'ALL'
      ? documents
      : documents.filter((d) => d.projectId === filterProjectId);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadErr(null);
    setUploadNotice(null);

    if (!effectiveUploadProjectId) {
      setUploadErr('Create a project first before uploading a PDF document.');
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setUploadErr('Only PDF (.pdf) files are supported.');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setUploadErr('PDF exceeds the 25 MB maximum size limit.');
      return;
    }

    setIsUploading(true);
    try {
      const res = await onUploadDocument(file, effectiveUploadProjectId);
      setUploadNotice(
        res.deduplicated
          ? `"${file.name}" already exists in this project — reused the stored copy without creating a duplicate.`
          : `"${file.name}" uploaded privately to Google Cloud Storage and indexed in Firestore.`
      );
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'PDF upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await onDeleteDocument(deleting.id);
      setDeleting(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy-900">Document Library</h2>
          <p className="text-xs text-slate-500">
            Privately stored PDFs in Google Cloud Storage with persistent Firestore metadata. Reopen
            any document without re-uploading.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={handleFileChange}
          />

          {projects.length > 0 && (
            <select
              aria-label="Target project for upload"
              value={effectiveUploadProjectId}
              onChange={(e) => setUploadProjectId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-navy-900 focus:border-navy-600 focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Upload to: {p.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={isUploading || projects.length === 0}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-navy-800 disabled:bg-slate-300 disabled:text-slate-500"
          >
            {isUploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            Upload PDF
          </button>
        </div>
      </div>

      {uploadNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {uploadNotice}
        </div>
      )}

      {(error || uploadErr) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{uploadErr || error}</span>
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">
          Showing <strong className="text-navy-900">{filteredDocs.length}</strong> stored document
          {filteredDocs.length === 1 ? '' : 's'}
        </span>

        <select
          aria-label="Filter documents by project"
          value={filterProjectId}
          onChange={(e) => setFilterProjectId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-navy-600 focus:outline-none"
        >
          <option value="ALL">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {loading && documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 shadow-sm">
          <Loader2 className="h-6 w-6 animate-spin text-navy-700" />
          <p className="mt-2.5 text-xs text-slate-500">Loading documents...</p>
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-navy-50 text-navy-700">
            <FileText className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-navy-900">No Uploaded Documents</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            {projects.length === 0
              ? 'Create a project in My Projects first, then upload PDFs to store them privately in Cloud Storage.'
              : 'Upload a PDF document above to extract page-numbered text and reuse it across verification sessions.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Pages / Size</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="flex items-start gap-2.5">
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                        <div className="min-w-0">
                          <p className="font-medium text-navy-900">{doc.filename}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Lock className="h-3 w-3 text-emerald-600" />
                              Private GCS
                            </span>
                            {!doc.hasExtractableText && (
                              <span className="inline-flex items-center gap-1 text-rose-600">
                                <AlertTriangle className="h-3 w-3" />
                                No extractable text
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{doc.projectName || '—'}</td>
                    <td className="px-4 py-3.5 font-mono text-slate-600">
                      {doc.pageCount}p · {formatBytes(doc.fileSizeBytes)}
                    </td>
                    <td className="px-4 py-3.5 text-slate-500">
                      {new Date(doc.uploadedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenDocumentInProject(doc.projectId, doc.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-navy-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-navy-800"
                        >
                          Open &amp; Verify
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadDocumentPdf(doc.id, doc.filename)}
                          className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-navy-900"
                          title="Download private PDF"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(doc)}
                          className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete document"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Document?"
        description={
          deleting
            ? `This will permanently delete "${deleting.filename}" from Google Cloud Storage and remove its metadata from Firestore. Historical verification sessions will remain readable, but you will no longer be able to run new queries on this PDF.`
            : ''
        }
        confirmLabel="Delete Document"
        isLoading={isDeleting}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
