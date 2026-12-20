import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DocumentSummary } from '../../shared/types';

interface DocumentPanelProps {
  document: DocumentSummary | null;
  isUploading: boolean;
  uploadError: string | null;
  inspectedPage?: { page: number; nonce: number } | null;
  onUpload: (file: File) => void;
  onRemove: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentPanel({
  document,
  isUploading,
  uploadError,
  inspectedPage = null,
  onUpload,
  onRemove,
}: DocumentPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inspectorRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadingFilename, setUploadingFilename] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showPages, setShowPages] = useState(false);
  const [selectedPage, setSelectedPage] = useState<number>(1);

  useEffect(() => {
    if (!inspectedPage || !document) return;
    if (inspectedPage.page >= 1 && inspectedPage.page <= document.pageCount) {
      setSelectedPage(inspectedPage.page);
      setShowPages(true);
      inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [inspectedPage, document]);

  const handleSelectedFile = (file: File | undefined) => {
    setLocalError(null);
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setLocalError('Please select a valid PDF (.pdf) file.');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setLocalError('PDF exceeds the 25 MB maximum file size.');
      return;
    }

    setSelectedPage(1);
    setUploadingFilename(file.name);
    onUpload(file);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    handleSelectedFile(file);
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isUploading) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    const file = e.dataTransfer.files?.[0];
    handleSelectedFile(file);
  };

  const combinedError = localError || uploadError;
  const currentPageData = document?.pages.find((p) => p.pageNumber === selectedPage) ?? document?.pages[0];

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-navy-900">Source Document</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Upload a PDF to extract page-indexed text for evidence verification.
        </p>
      </div>

      <div className="p-5">
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={handleInputChange}
        />

        {!document ? (
          <div
            role="button"
            tabIndex={0}
            onClick={() => !isUploading && inputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-9 text-center transition-colors ${
              isDragging
                ? 'border-navy-600 bg-navy-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-navy-500 hover:bg-navy-50/30'
            } ${isUploading ? 'pointer-events-none opacity-75' : ''}`}
          >
            {isUploading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-navy-700" />
                <p className="mt-3 max-w-full truncate px-2 text-sm font-medium text-navy-900">
                  {uploadingFilename
                    ? `Extracting "${uploadingFilename}"...`
                    : 'Extracting PDF pages...'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Preserving page numbers and indexing passages
                </p>
              </>
            ) : (
              <>
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-navy-50 text-navy-700 transition-colors group-hover:bg-navy-100">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-medium text-navy-900">
                  Drop a PDF here, or <span className="text-navy-600 underline">browse</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  PDF with selectable text · Up to 25 MB
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-white">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-sm font-semibold text-navy-900"
                    title={document.filename}
                  >
                    {document.filename}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatBytes(document.fileSizeBytes)} · Uploaded{' '}
                    {new Date(document.uploadedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-200/80 pt-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Pages
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-navy-900">
                    {document.pageCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Text Pages
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-navy-900">
                    {document.pagesWithText}/{document.pageCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Words
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-navy-900">
                    {document.wordCount.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Replace PDF
                </button>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => {
                    setShowPages(false);
                    onRemove();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                  title="Remove document"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            </div>

            {/* Warning for PDF with no extractable text or partially empty pages */}
            {document.warning && (
              <div
                role="alert"
                className={`rounded-lg border p-3.5 text-xs leading-relaxed ${
                  !document.hasExtractableText
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      !document.hasExtractableText ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <div>
                    <p className="font-semibold">
                      {!document.hasExtractableText
                        ? 'No Extractable Text Detected'
                        : 'Partial Text Extraction Notice'}
                    </p>
                    <p className="mt-1 opacity-90">{document.warning}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Collapsible Extracted Page Text Inspector */}
            {document.hasExtractableText && (
              <div ref={inspectorRef} className="rounded-lg border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setShowPages((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-navy-800 transition-colors hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2">
                    <BookOpen className="h-3.5 w-3.5 text-navy-600" />
                    Inspect Extracted Pages
                  </span>
                  {showPages ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                {showPages && currentPageData && (
                  <div className="border-t border-slate-100 p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="page-selector"
                        className="text-[11px] font-medium text-slate-500"
                      >
                        Page Reference
                      </label>
                      <select
                        id="page-selector"
                        value={currentPageData.pageNumber}
                        onChange={(e) => setSelectedPage(Number(e.target.value))}
                        className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-navy-900 focus:border-navy-600 focus:outline-none"
                      >
                        {document.pages.map((p) => (
                          <option key={p.pageNumber} value={p.pageNumber}>
                            Page {p.pageNumber} ({p.wordCount} words)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="custom-scrollbar max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 whitespace-pre-wrap">
                      {currentPageData.text || '(No selectable text extracted from this page.)'}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {combinedError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{combinedError}</span>
          </div>
        )}
      </div>
    </section>
  );
}
