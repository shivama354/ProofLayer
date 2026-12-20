import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  FileText,
  HelpCircle,
  Quote,
  XCircle,
} from 'lucide-react';
import type {
  ClaimVerificationResult,
  VerificationStatus,
} from '../../shared/types';

interface ClaimListProps {
  claims: ClaimVerificationResult[];
  activeFilter: VerificationStatus | 'ALL';
  onClearFilter: () => void;
  onInspectPage?: (pageNumber: number) => void;
}

const STATUS_META: Record<
  VerificationStatus,
  {
    label: string;
    badgeClass: string;
    borderAccent: string;
    Icon: typeof CheckCircle2;
  }
> = {
  FOUND: {
    label: 'FOUND',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    borderAccent: 'border-l-emerald-500',
    Icon: CheckCircle2,
  },
  CONFLICTING: {
    label: 'CONFLICTING',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
    borderAccent: 'border-l-rose-500',
    Icon: XCircle,
  },
  NOT_LOCATED: {
    label: 'NOT LOCATED',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    borderAccent: 'border-l-amber-500',
    Icon: HelpCircle,
  },
};

export function ClaimList({
  claims,
  activeFilter,
  onClearFilter,
  onInspectPage,
}: ClaimListProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    // Expand first 2 claims by default so quotations are immediately discoverable
    return new Set(claims.slice(0, 2).map((c) => c.id));
  });
  const [showPassagesIds, setShowPassagesIds] = useState<Set<string>>(new Set());

  const filteredClaims =
    activeFilter === 'ALL'
      ? claims
      : claims.filter((c) => c.status === activeFilter);

  const allExpanded =
    filteredClaims.length > 0 &&
    filteredClaims.every((c) => expandedIds.has(c.id));

  const toggleClaim = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const togglePassages = (id: string) => {
    setShowPassagesIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(filteredClaims.map((c) => c.id)));
    }
  };

  if (claims.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <FileSearch className="h-5 w-5" />
        </div>
        <h3 className="mt-3 text-sm font-semibold text-navy-900">
          No Verifiable Factual Claims Extracted
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
          The generated response did not make specific factual assertions about the
          document (for example, the uploaded PDF may not cover the topic of your
          question). Try asking about a topic explicitly covered in the document.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-navy-900">
            Claim-by-Claim Verification
          </h2>
          <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-xs font-medium text-slate-700">
            {filteredClaims.length} of {claims.length}
          </span>
          {activeFilter !== 'ALL' && (
            <button
              type="button"
              onClick={onClearFilter}
              className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-navy-700 hover:bg-slate-50"
            >
              Filter: {STATUS_META[activeFilter].label} ×
            </button>
          )}
        </div>

        {filteredClaims.length > 0 && (
          <button
            type="button"
            onClick={toggleAll}
            className="text-xs font-medium text-navy-700 hover:text-navy-900 hover:underline"
          >
            {allExpanded ? 'Collapse all quotations' : 'Expand all quotations'}
          </button>
        )}
      </div>

      {filteredClaims.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm text-slate-600">
            No claims match the{' '}
            <span className="font-mono font-semibold">
              {activeFilter !== 'ALL' ? STATUS_META[activeFilter].label : ''}
            </span>{' '}
            filter.
          </p>
          <button
            type="button"
            onClick={onClearFilter}
            className="mt-2 text-xs font-medium text-navy-700 hover:underline"
          >
            Show all claims
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredClaims.map((item, idx) => {
            const meta = STATUS_META[item.status];
            const Icon = meta.Icon;
            const isExpanded = expandedIds.has(item.id);
            const showPassages = showPassagesIds.has(item.id);

            return (
              <article
                key={item.id}
                className={`overflow-hidden rounded-xl border border-slate-200 border-l-4 bg-white shadow-sm transition-shadow hover:shadow ${meta.borderAccent}`}
              >
                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-medium text-slate-400">
                          CLAIM #{idx + 1}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          <Icon className="h-3 w-3" />
                          {meta.label}
                        </span>
                        {item.pageNumber !== null ? (
                          onInspectPage ? (
                            <button
                              type="button"
                              onClick={() => onInspectPage(item.pageNumber!)}
                              title={`Inspect extracted text on Page ${item.pageNumber}`}
                              className="inline-flex items-center gap-1 rounded-md border border-navy-200 bg-navy-50 px-2 py-0.5 font-mono text-[11px] font-medium text-navy-800 transition-colors hover:border-navy-400 hover:bg-navy-100"
                            >
                              <FileText className="h-3 w-3" />
                              Page {item.pageNumber}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-navy-200 bg-navy-50 px-2 py-0.5 font-mono text-[11px] font-medium text-navy-800">
                              <FileText className="h-3 w-3" />
                              Page {item.pageNumber}
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                            No page located
                          </span>
                        )}
                      </div>

                      <p className="mt-2.5 text-sm font-medium leading-snug text-navy-950">
                        {item.claim}
                      </p>
                    </div>
                  </div>

                  {/* Short reasoning */}
                  <div className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-navy-900">Reasoning: </span>
                    {item.reasoning}
                  </div>

                  {/* Expandable evidence quotation toggle */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => toggleClaim(item.id)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-700 transition-colors hover:text-navy-900"
                    >
                      <Quote className="h-3.5 w-3.5" />
                      <span>
                        {isExpanded
                          ? 'Hide Evidence Quotation'
                          : 'Show Evidence Quotation'}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {item.retrievedPassages.length > 0 && (
                      <span className="font-mono text-[11px] text-slate-400">
                        {item.retrievedPassages.length} candidate passage
                        {item.retrievedPassages.length === 1 ? '' : 's'} checked
                      </span>
                    )}
                  </div>

                  {/* Expandable quotation body */}
                  {isExpanded && (
                    <div className="mt-3 space-y-3">
                      {item.quote && item.pageNumber !== null ? (
                        <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                              Original Evidence Quotation
                            </span>
                            <span className="rounded bg-navy-900 px-2 py-0.5 font-mono text-[11px] font-medium text-white">
                              PDF Page {item.pageNumber}
                            </span>
                          </div>
                          <blockquote className="border-l-2 border-navy-400 pl-3.5 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                            “{item.quote}”
                          </blockquote>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-500">
                          No verbatim supporting or contradicting quotation was found in
                          the uploaded PDF for this claim.
                        </div>
                      )}

                      {item.retrievedPassages.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => togglePassages(item.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-navy-800"
                          >
                            {showPassages ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                            {showPassages
                              ? 'Hide retrieved keyword passages'
                              : `View ${item.retrievedPassages.length} retrieved keyword passage${
                                  item.retrievedPassages.length === 1 ? '' : 's'
                                }`}
                          </button>

                          {showPassages && (
                            <div className="mt-2 space-y-2">
                              {item.retrievedPassages.map((passage) => (
                                <div
                                  key={passage.passageId}
                                  className="rounded-md border border-slate-200 bg-white p-3 text-xs"
                                >
                                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono text-[11px] font-semibold text-navy-800">
                                        Page {passage.pageNumber} · {passage.passageId}
                                      </span>
                                      {passage.retrievalSource === 'exception' && (
                                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 border border-amber-200">
                                          Exception / Limit
                                        </span>
                                      )}
                                      {passage.retrievalSource === 'neighbor' && (
                                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                          Neighbour Clause
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1">
                                      {passage.matchedKeywords.slice(0, 6).map((kw) => (
                                        <span
                                          key={kw}
                                          className="rounded bg-navy-50 px-1.5 py-0.5 font-mono text-[10px] text-navy-700"
                                        >
                                          {kw}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                  <p className="leading-relaxed text-slate-600">
                                    {passage.text}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
