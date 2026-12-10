import { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  MapPin,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { ExtractedInvoice, FieldConfusion, TriageResult } from '../types/invoice';
import { getActiveConfusions } from '../engine/confusionDetector';
import { formatMoney } from '../engine/normalize';

interface TriageSummaryProps {
  triage: TriageResult;
  extracted: ExtractedInvoice;
  engineLabel: string;
  activeConfusionKey: string | null;
  onFocusConfusion: (fieldKey: string) => void;
  onResolveConfusion: (fieldKey: string, chosenValue?: string) => void;
}

export function TriageSummary({
  triage,
  extracted,
  engineLabel,
  activeConfusionKey,
  onFocusConfusion,
  onResolveConfusion,
}: TriageSummaryProps) {
  const [showDuplicateJson, setShowDuplicateJson] = useState(false);

  const verdictStyles = {
    SAFE_TO_APPROVE: {
      container: 'bg-emerald-50 border-emerald-300 text-emerald-950',
      badge: 'bg-emerald-600 text-white',
      label: 'SAFE TO APPROVE',
      Icon: ShieldCheck,
    },
    NEEDS_HUMAN_LOOK: {
      container: 'bg-amber-50 border-amber-300 text-amber-950',
      badge: 'bg-amber-600 text-white',
      label: 'NEEDS HUMAN LOOK',
      Icon: AlertTriangle,
    },
    HOLD: {
      container: 'bg-rose-50 border-rose-300 text-rose-950',
      badge: 'bg-rose-600 text-white',
      label: 'HOLD — DO NOT PAY',
      Icon: ShieldAlert,
    },
  }[triage.verdict];

  const VerdictIcon = verdictStyles.Icon;
  const activeConfusions: FieldConfusion[] = getActiveConfusions(extracted);
  const scores = triage.categoryScores;

  const categoryItems = [
    { label: 'Vendor & Identity', score: scores.vendor },
    { label: 'Invoice & PO Refs', score: scores.identifiers },
    { label: 'Dates & Terms', score: scores.dates },
    { label: 'Line Items & Totals', score: scores.financials },
  ];

  return (
    <div className="space-y-3">
      {/* Primary Verdict Banner */}
      <div className={`rounded-xl border p-4 shadow-xs ${verdictStyles.container}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`p-2 rounded-lg shrink-0 ${verdictStyles.badge}`}>
              <VerdictIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs font-bold tracking-wider px-2.5 py-0.5 rounded-full ${verdictStyles.badge}`}>
                  {verdictStyles.label}
                </span>
                <span className="text-xs font-medium opacity-75">Engine: {engineLabel}</span>
              </div>
              <p className="mt-1.5 text-sm font-semibold leading-snug">{triage.headline}</p>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wide font-semibold opacity-70">
                AI Confidence
              </div>
              <div className="text-xl font-bold tabular-nums">{scores.overallAiConfidence}%</div>
            </div>
            <div className="text-right pl-3 border-l border-black/15">
              <div className="text-[10px] uppercase tracking-wide font-semibold opacity-70">
                Trust Score
              </div>
              <div className="text-xl font-bold tabular-nums">{triage.trustScore}/100</div>
            </div>
          </div>
        </div>

        {triage.reasons.length > 0 && (
          <ul className="mt-3 pt-3 border-t border-black/10 space-y-1 text-xs">
            {triage.reasons.map((reason, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <span className="mt-1 w-1.5 h-1.5 rounded-full bg-current shrink-0 opacity-75" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Feature 2: AI Confused Areas Callout Box (Points right to document bbox) */}
      {activeConfusions.length > 0 && (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3.5 text-amber-950 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-900">
              <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
              AI Needs Confirmation on {activeConfusions.length} Confused Area(s)
            </div>
            <span className="text-[11px] text-amber-800">Click “Point on Doc” to highlight exact spot</span>
          </div>

          <div className="space-y-2">
            {activeConfusions.map((conf) => {
              const isFocused = activeConfusionKey === conf.fieldKey;
              return (
                <div
                  key={conf.fieldKey}
                  className={`rounded-lg border p-2.5 bg-white text-xs flex flex-col gap-2 transition-colors ${
                    isFocused ? 'border-rose-400 ring-2 ring-amber-300' : 'border-amber-200'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{conf.fieldLabel}: </span>
                      <span className="text-slate-800">{conf.question}</span>
                    </div>
                    {conf.bbox && (
                      <button
                        type="button"
                        onClick={() => onFocusConfusion(conf.fieldKey)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold shrink-0 ${
                          isFocused
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                        }`}
                      >
                        <MapPin className="w-3 h-3" />
                        {isFocused ? 'Pinned on Doc' : 'Point on Doc'}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {conf.alternatives.map((alt, i) => (
                      <button
                        key={alt}
                        type="button"
                        onClick={() => onResolveConfusion(conf.fieldKey, alt)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                          i === 0
                            ? 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100'
                            : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        Use “{alt}”
                      </button>
                    ))}
                    {conf.alternatives.length === 0 && (
                      <button
                        type="button"
                        onClick={() => onResolveConfusion(conf.fieldKey)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 border border-emerald-300 text-emerald-900 hover:bg-emerald-100"
                      >
                        Confirm Checked
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Feature 3: Invoice Score for AI Category Confidence */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <BarChart3 className="w-3.5 h-3.5 text-sky-600" />
            AI Category Confidence Scores
          </div>
          <span className="text-xs font-bold text-slate-800 tabular-nums">
            Overall: {scores.overallAiConfidence}%
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {categoryItems.map((cat) => {
            const barColor =
              cat.score >= 85
                ? 'bg-emerald-500'
                : cat.score >= 65
                ? 'bg-amber-500'
                : 'bg-rose-500';
            const textColor =
              cat.score >= 85
                ? 'text-emerald-700'
                : cat.score >= 65
                ? 'text-amber-700'
                : 'text-rose-700';
            return (
              <div key={cat.label} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                  <span className="truncate">{cat.label}</span>
                  <span className={`tabular-nums ${textColor}`}>{cat.score}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${cat.score}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Explicit Duplicate Match Alert */}
      {triage.duplicateMatches.length > 0 && (
        <div className="rounded-xl border-2 border-rose-400 bg-rose-50/90 p-3.5 text-rose-950">
          <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wide text-rose-800">
            <AlertOctagon className="w-4 h-4 shrink-0" />
            Duplicate Payment Prevention Alert ({triage.duplicateMatches.length})
          </div>
          <div className="mt-2 space-y-2">
            {triage.duplicateMatches.map((m) => (
              <div
                key={m.ledgerEntryId}
                className="bg-white rounded-lg border border-rose-200 p-2.5 text-xs flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-rose-900">
                    Matched: {m.matchedVendor} — {m.matchedInvoiceNumber}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold uppercase text-[10px]">
                    {m.matchedStatus.replace(/_/g, ' ')} • {formatMoney(m.matchedTotal)}
                  </span>
                </div>
                <p className="text-slate-700">{m.explanation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Feature 1: Duplicate Comparison API Report (Uploaded JSON vs Stored Invoices) */}
      {triage.duplicateReport && (
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-700">
              <Server className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              <span>
                <span className="font-semibold text-slate-900">{triage.duplicateReport.endpoint}:</span>{' '}
                Compared uploaded JSON vs{' '}
                <span className="font-semibold">{triage.duplicateReport.invoicesScannedCount}</span> stored invoice(s) (past{' '}
                {triage.duplicateReport.lookbackDays > 0
                  ? `${triage.duplicateReport.lookbackDays} days`
                  : 'all history'}
                )
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowDuplicateJson((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-900"
            >
              {showDuplicateJson ? (
                <>
                  Hide JSON Comparison <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Inspect JSON Comparison <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>

          {showDuplicateJson && (
            <div className="mt-2.5 pt-2.5 border-t border-slate-200 space-y-2">
              <div className="text-[11px] font-semibold text-slate-600">
                Uploaded Extracted JSON Snapshot:
              </div>
              <pre className="bg-slate-950 text-slate-100 rounded-lg p-2.5 text-[11px] font-mono overflow-x-auto">
                {JSON.stringify(triage.duplicateReport.uploadedSnapshot, null, 2)}
              </pre>
              <div className="text-[11px] font-semibold text-slate-600">
                Compared Against Stored Invoices:
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-2 py-1.5 font-semibold">Invoice #</th>
                      <th className="text-left px-2 py-1.5 font-semibold">Vendor</th>
                      <th className="text-left px-2 py-1.5 font-semibold">Date</th>
                      <th className="text-right px-2 py-1.5 font-semibold">Total</th>
                      <th className="text-left px-2 py-1.5 font-semibold">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {triage.duplicateReport.comparedRecords.map((r) => (
                      <tr key={r.ledgerEntryId} className={r.matched ? 'bg-rose-50' : ''}>
                        <td className="px-2 py-1.5 font-mono">{r.invoiceNumber}</td>
                        <td className="px-2 py-1.5">{r.vendorName}</td>
                        <td className="px-2 py-1.5 tabular-nums">{r.invoiceDate}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {formatMoney(r.totalAmount)}
                        </td>
                        <td className="px-2 py-1.5 font-semibold">
                          <span className={r.matched ? 'text-rose-700' : 'text-emerald-700'}>
                            {r.reason}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Deterministic Verification Checklist */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
          Deterministic Verification Checks
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {triage.checks.map((check) => {
            const badge =
              check.severity === 'pass'
                ? { icon: CheckCircle2, cls: 'text-emerald-600', bg: 'bg-emerald-50/60 border-emerald-200' }
                : check.severity === 'warn'
                ? { icon: AlertTriangle, cls: 'text-amber-600', bg: 'bg-amber-50/70 border-amber-200' }
                : { icon: AlertOctagon, cls: 'text-rose-600', bg: 'bg-rose-50/80 border-rose-200' };
            const Icon = badge.icon;
            return (
              <div key={check.id} className={`rounded-lg border p-2.5 text-xs ${badge.bg}`}>
                <div className="flex items-start gap-2">
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${badge.cls}`} />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{check.label}</div>
                    <div className="text-slate-700 mt-0.5">{check.summary}</div>
                    {check.details && (
                      <div className="text-[11px] text-slate-600 mt-1 leading-snug">
                        {check.details}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
