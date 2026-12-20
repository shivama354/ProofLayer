import { CheckCircle2, HelpCircle, XCircle } from 'lucide-react';
import type {
  VerificationStatus,
  VerificationSummaryCounts,
} from '../../shared/types';

interface StatusCardsProps {
  summary: VerificationSummaryCounts;
  activeFilter: VerificationStatus | 'ALL';
  onFilterChange: (filter: VerificationStatus | 'ALL') => void;
}

interface CardConfig {
  status: VerificationStatus;
  label: string;
  description: string;
  countKey: keyof Pick<VerificationSummaryCounts, 'found' | 'conflicting' | 'notLocated'>;
  Icon: typeof CheckCircle2;
  iconClass: string;
  badgeClass: string;
  activeRing: string;
  barClass: string;
}

const CARD_CONFIGS: CardConfig[] = [
  {
    status: 'FOUND',
    label: 'FOUND',
    description: 'Supported by document evidence',
    countKey: 'found',
    Icon: CheckCircle2,
    iconClass: 'text-emerald-600 bg-emerald-50 border-emerald-200',
    badgeClass: 'text-emerald-700',
    activeRing: 'ring-2 ring-emerald-500 border-emerald-300 bg-emerald-50/30',
    barClass: 'bg-emerald-500',
  },
  {
    status: 'CONFLICTING',
    label: 'CONFLICTING',
    description: 'Contradicted by document evidence',
    countKey: 'conflicting',
    Icon: XCircle,
    iconClass: 'text-rose-600 bg-rose-50 border-rose-200',
    badgeClass: 'text-rose-700',
    activeRing: 'ring-2 ring-rose-500 border-rose-300 bg-rose-50/30',
    barClass: 'bg-rose-500',
  },
  {
    status: 'NOT_LOCATED',
    label: 'NOT LOCATED',
    description: 'No sufficient evidence found',
    countKey: 'notLocated',
    Icon: HelpCircle,
    iconClass: 'text-amber-600 bg-amber-50 border-amber-200',
    badgeClass: 'text-amber-700',
    activeRing: 'ring-2 ring-amber-500 border-amber-300 bg-amber-50/30',
    barClass: 'bg-amber-500',
  },
];

export function StatusCards({
  summary,
  activeFilter,
  onFilterChange,
}: StatusCardsProps) {
  return (
    <section aria-label="Verification status summary">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {CARD_CONFIGS.map((card) => {
          const count = summary[card.countKey];
          const pct =
            summary.total > 0 ? Math.round((count / summary.total) * 100) : 0;
          const isActive = activeFilter === card.status;
          const Icon = card.Icon;

          return (
            <button
              key={card.status}
              type="button"
              onClick={() =>
                onFilterChange(isActive ? 'ALL' : card.status)
              }
              className={`group flex flex-col justify-between rounded-xl border bg-white p-4 text-left shadow-sm transition-all hover:shadow ${
                isActive
                  ? card.activeRing
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <div>
                  <span
                    className={`inline-block font-mono text-xs font-semibold tracking-wide ${card.badgeClass}`}
                  >
                    {card.label}
                  </span>
                  <p className="mt-1 text-xs text-slate-500">
                    {card.description}
                  </p>
                </div>
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${card.iconClass}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>

              <div className="mt-4 w-full">
                <div className="flex items-baseline justify-between">
                  <span className="font-mono text-2xl font-bold text-navy-900">
                    {count}
                  </span>
                  <span className="font-mono text-xs text-slate-500">
                    {pct}% of {summary.total}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${card.barClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
