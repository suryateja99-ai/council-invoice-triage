import { History } from 'lucide-react';
import type { InvoiceReviewItem, LedgerEntry } from '../types/invoice';
import { formatMoney } from '../engine/normalize';

interface LastFiveHistoryProps {
  queue: InvoiceReviewItem[];
  ledger: LedgerEntry[];
  onSelectQueueItem?: (id: string) => void;
}

interface HistoryRow {
  id: string;
  queueItemId?: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number | null;
  currency: string;
  category: 'safe_to_approve' | 'needs_human_look' | 'hold_duplicate';
  aiConfidence: number | null;
  sourceLabel: string;
}

export function LastFiveHistory({
  queue,
  ledger,
  onSelectQueueItem,
}: LastFiveHistoryProps) {
  const fromQueue: HistoryRow[] = queue.map((q) => ({
    id: `q-${q.id}`,
    queueItemId: q.id,
    vendorName: q.extracted.vendorName.value || q.fileName,
    invoiceNumber: q.extracted.invoiceNumber.value || '—',
    invoiceDate: q.extracted.invoiceDate.value || q.uploadedAt.slice(0, 10),
    totalAmount: q.extracted.totalAmount.value,
    currency: q.extracted.currency.value || 'AUD',
    category:
      q.triage.verdict === 'SAFE_TO_APPROVE'
        ? 'safe_to_approve'
        : q.triage.verdict === 'NEEDS_HUMAN_LOOK'
        ? 'needs_human_look'
        : 'hold_duplicate',
    aiConfidence: q.triage.categoryScores.overallAiConfidence,
    sourceLabel: q.reviewStatus === 'pending_review' ? 'In Review' : q.reviewStatus.replace(/_/g, ' '),
  }));

  const seenInv = new Set(fromQueue.map((r) => `${r.vendorName}|${r.invoiceNumber}`));
  const fromLedger: HistoryRow[] = ledger
    .filter((l) => !seenInv.has(`${l.vendorName}|${l.invoiceNumber}`))
    .map((l) => ({
      id: `l-${l.id}`,
      vendorName: l.vendorName,
      invoiceNumber: l.invoiceNumber,
      invoiceDate: l.invoiceDate,
      totalAmount: l.totalAmount,
      currency: l.currency,
      category:
        l.triageCategory ??
        (l.status === 'rejected' ? 'hold_duplicate' : 'safe_to_approve'),
      aiConfidence: l.aiConfidenceScore ?? null,
      sourceLabel: l.status.replace(/_/g, ' '),
    }));

  const lastFive = [...fromQueue, ...fromLedger].slice(0, 5);

  const counts = {
    safe_to_approve: lastFive.filter((r) => r.category === 'safe_to_approve').length,
    needs_human_look: lastFive.filter((r) => r.category === 'needs_human_look').length,
    hold_duplicate: lastFive.filter((r) => r.category === 'hold_duplicate').length,
  };

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-sky-600" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Last 5 Invoices — Categorized History
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
            Safe to Approve: {counts.safe_to_approve}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
            Needs Human Look: {counts.needs_human_look}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
            Hold / Duplicate: {counts.hold_duplicate}
          </span>
        </div>
      </div>

      {lastFive.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-center text-xs text-slate-500">
          No invoices processed yet. Upload a supplier PDF or scanned image above to build your categorized history.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {lastFive.map((row) => {
            const catBadge =
              row.category === 'safe_to_approve'
                ? { label: 'Safe to Approve', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' }
                : row.category === 'needs_human_look'
                ? { label: 'Needs Human Look', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
                : { label: 'Hold / Duplicate', cls: 'bg-rose-100 text-rose-800 border-rose-200' };

            return (
              <div
                key={row.id}
                onClick={() => {
                  if (row.queueItemId) onSelectQueueItem?.(row.queueItemId);
                }}
                className={`rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs flex flex-col justify-between gap-1.5 ${
                  row.queueItemId ? 'cursor-pointer hover:border-sky-400 hover:bg-sky-50/40' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${catBadge.cls}`}>
                      {catBadge.label}
                    </span>
                    {row.aiConfidence !== null && (
                      <span className="text-[10px] font-semibold text-slate-600 tabular-nums">
                        AI {row.aiConfidence}%
                      </span>
                    )}
                  </div>
                  <div className="font-semibold text-slate-900 mt-1.5 truncate" title={row.vendorName}>
                    {row.vendorName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 truncate">{row.invoiceNumber}</div>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80 text-[11px]">
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatMoney(row.totalAmount, row.currency)}
                  </span>
                  <span className="text-slate-500 capitalize">{row.sourceLabel}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
