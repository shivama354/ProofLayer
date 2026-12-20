import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  MessageSquareText,
  Sparkles,
  X,
} from 'lucide-react';
import type { DocumentSummary, SavedPrompt, VerificationMode } from '../../shared/types';

interface QuestionPanelProps {
  document: DocumentSummary | null;
  isVerifying: boolean;
  mode: VerificationMode;
  onModeChange: (mode: VerificationMode) => void;
  inputValue: string;
  onInputChange: (value: string) => void;
  savedPrompts?: SavedPrompt[];
  selectedPromptId?: string | null;
  onSelectPrompt?: (prompt: SavedPrompt | null) => void;
  onSubmit: () => void;
}

const QUESTION_STAGES = [
  'Generating grounded answer from PDF...',
  'Extracting individual factual claims...',
  'Retrieving PDF passages & verifying claims...',
];

const VERIFY_TEXT_STAGES = [
  'Extracting individual factual claims...',
  'Retrieving matching PDF passages...',
  'Verifying every claim against source text...',
];

export function QuestionPanel({
  document,
  isVerifying,
  mode,
  onModeChange,
  inputValue,
  onInputChange,
  savedPrompts = [],
  selectedPromptId = null,
  onSelectPrompt,
  onSubmit,
}: QuestionPanelProps) {
  const [stageIndex, setStageIndex] = useState(0);

  const stages = mode === 'question' ? QUESTION_STAGES : VERIFY_TEXT_STAGES;

  useEffect(() => {
    if (!isVerifying) {
      setStageIndex(0);
      return;
    }

    const timer1 = setTimeout(() => setStageIndex(1), 2200);
    const timer2 = setTimeout(() => setStageIndex(2), 4800);
    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [isVerifying, mode]);

  const selectedPrompt = savedPrompts.find((p) => p.id === selectedPromptId) ?? null;

  const canSubmit =
    Boolean(document?.hasExtractableText) &&
    (inputValue.trim().length > 0 || Boolean(selectedPrompt && mode === 'question')) &&
    !isVerifying;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit) onSubmit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmit) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-navy-900">
            {mode === 'question'
              ? 'Ask a Question About the Document'
              : 'Verify Claims in Existing Text'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {mode === 'question'
              ? 'Gemini generates a document-grounded answer, extracts each factual claim, and checks it against the PDF.'
              : 'Paste any AI-generated statement to decompose its claims and verify each one against the uploaded PDF.'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Verification mode"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'question'}
            disabled={isVerifying}
            onClick={() => onModeChange('question')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
              mode === 'question'
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Ask Document
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'verify_text'}
            disabled={isVerifying}
            onClick={() => onModeChange('verify_text')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
              mode === 'verify_text'
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Verify Text
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-5">
        {/* Saved Prompt Picker from Prompt Library */}
        {savedPrompts.length > 0 && onSelectPrompt && (
          <div className="mb-3.5 rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="saved-prompt-select"
                className="flex items-center gap-1.5 text-xs font-medium text-navy-900"
              >
                <BookMarked className="h-3.5 w-3.5 text-navy-600" />
                Saved Prompt (Optional)
              </label>

              <div className="flex items-center gap-1.5">
                <select
                  id="saved-prompt-select"
                  disabled={!document?.hasExtractableText || isVerifying}
                  value={selectedPromptId ?? ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    const found = savedPrompts.find((p) => p.id === id) ?? null;
                    onSelectPrompt(found);
                    if (found && !inputValue.trim() && mode === 'question') {
                      onInputChange(found.promptText);
                    }
                  }}
                  className="max-w-[260px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-navy-900 focus:border-navy-600 focus:outline-none disabled:opacity-50"
                >
                  <option value="">None (use custom question)</option>
                  {savedPrompts.map((prompt) => (
                    <option key={prompt.id} value={prompt.id}>
                      {prompt.name}
                    </option>
                  ))}
                </select>

                {selectedPrompt && (
                  <button
                    type="button"
                    disabled={isVerifying}
                    onClick={() => onSelectPrompt(null)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                    title="Clear selected prompt"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {selectedPrompt && (
              <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                <span className="font-semibold text-navy-800">Attached prompt:</span>{' '}
                {selectedPrompt.promptText}
              </p>
            )}
          </div>
        )}

        <label htmlFor="prooflayer-query-input" className="sr-only">
          {mode === 'question' ? 'Question about the document' : 'Statement to verify'}
        </label>
        <textarea
          id="prooflayer-query-input"
          rows={mode === 'question' ? 3 : 4}
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!document?.hasExtractableText || isVerifying}
          placeholder={
            !document
              ? 'Upload a PDF document on the left to begin...'
              : !document.hasExtractableText
                ? 'Upload a PDF with selectable text to enable verification...'
                : mode === 'question'
                  ? 'e.g., What are the key revenue figures, timelines, or policy requirements stated in this document?'
                  : 'Paste an AI-generated summary or claims here to check every statement against the PDF...'
          }
          className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-600/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            {document?.hasExtractableText ? (
              <span>
                Press <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">Ctrl</kbd> +{' '}
                <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">Enter</kbd> to submit
              </span>
            ) : (
              <span>Waiting for a text-bearing PDF document</span>
            )}
          </p>

          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
          >
            {isVerifying ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying Evidence...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {mode === 'question' ? 'Ask & Verify Claims' : 'Verify Claims'}
              </>
            )}
          </button>
        </div>

        {/* Multi-step pipeline progress indicator while verifying */}
        {isVerifying && (
          <div className="mt-4 rounded-lg border border-navy-100 bg-navy-50/50 p-3.5">
            <div className="space-y-2">
              {stages.map((label, idx) => {
                const isDone = idx < stageIndex;
                const isActive = idx === stageIndex;
                return (
                  <div
                    key={label}
                    className={`flex items-center gap-2.5 text-xs ${
                      isActive
                        ? 'font-medium text-navy-900'
                        : isDone
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : isActive ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-navy-700" />
                    ) : (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                      </span>
                    )}
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
