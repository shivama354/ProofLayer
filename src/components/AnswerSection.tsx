import { useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import type { VerificationMode } from '../../shared/types';

interface AnswerSectionProps {
  mode: VerificationMode;
  question: string | null;
  answer: string;
  model: string;
  processedAt: string;
}

export function AnswerSection({
  mode,
  question,
  answer,
  model,
  processedAt,
}: AnswerSectionProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-navy-900 text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-sm font-semibold text-navy-900">
            {mode === 'question' ? 'AI-Generated Answer' : 'Evaluated Statement'}
          </h2>
          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600">
            {model}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">
            {new Date(processedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-navy-900"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>

      <div className="border-l-4 border-navy-800 px-5 py-4">
        {question && (
          <p className="mb-2.5 text-xs font-medium text-slate-500">
            Question: <span className="text-slate-700">{question}</span>
          </p>
        )}
        <div className="space-y-2.5 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
          {answer}
        </div>
      </div>
    </section>
  );
}
