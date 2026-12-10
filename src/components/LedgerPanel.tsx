import { useState } from 'react';
import { Database, Search, Trash2 } from 'lucide-react';
import type { LedgerEntry } from '../types/invoice';
import { formatMoney } from '../engine/normalize';

interface LedgerPanelProps {
  ledger: LedgerEntry[];
  onClearLedger: () => void;
}

export function LedgerPanel({ ledger, onClearLedger }: LedgerPanelProps) {
  const [query, setQuery] = useState('');

  const filteredLedger = ledger.filter((entry) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.vendorName.toLowerCase().includes(q) ||
      entry.invoiceNumber.toLowerCase().includes(q) ||
      (entry.purchaseOrderNumber ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-sky-100 text-sky-700">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Council Payment Ledger ({ledger.length} records)
            </h2>
            <p className="text-xs text-slate-500">
              Every uploaded invoice is cross-checked against this ledger to prevent duplicate payments.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search vendor, invoice #..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
          {ledger.length > 0 && (
            <button
              type="button"
              onClick={onClearLedger}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear Ledger
            </button>
          )}
        </div>
      </div>

      {filteredLedger.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center text-xs text-slate-500">
          {ledger.length === 0
            ? 'No invoices in the ledger yet. Invoices approved on the Review Desk are recorded here automatically.'
            : 'No ledger records match your search.'}
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="text-left font-semibold px-3 py-2.5">Vendor</th>
                <th className="text-left font-semibold px-3 py-2.5">Invoice #</th>
                <th className="text-left font-semibold px-3 py-2.5">PO #</th>
                <th className="text-left font-semibold px-3 py-2.5">Invoice Date</th>
                <th className="text-right font-semibold px-3 py-2.5">Total</th>
                <th className="text-left font-semibold px-3 py-2.5">Status</th>
                <th className="text-left font-semibold px-3 py-2.5">Processed By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLedger.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5 font-medium text-slate-900">
                    {e.vendorName}
                    {e.notes && <div className="text-[11px] font-normal text-slate-500">{e.notes}</div>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-800 whitespace-nowrap">{e.invoiceNumber}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{e.purchaseOrderNumber || '—'}</td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-700 whitespace-nowrap">{e.invoiceDate}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                    {formatMoney(e.totalAmount, e.currency)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        e.status === 'paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : e.status === 'queued_for_payment'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {e.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{e.processedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
