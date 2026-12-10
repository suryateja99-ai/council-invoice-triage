import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
import type { ConfidenceLevel, ExtractedField, ExtractedInvoice, LineItem } from '../types/invoice';
import { roundMoney } from '../engine/normalize';

interface ExtractedFieldsEditorProps {
  invoice: ExtractedInvoice;
  activeConfusionKey?: string | null;
  onChange: (updated: ExtractedInvoice, changedFieldLabel: string) => void;
}

function ConfidencePill({
  confidence,
  edited,
  sourceNote,
}: {
  confidence: ConfidenceLevel;
  edited?: boolean;
  sourceNote?: string;
}) {
  if (edited) {
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-100 text-sky-800"
        title={sourceNote}
      >
        Edited
      </span>
    );
  }
  const styles =
    confidence === 'high'
      ? 'bg-emerald-100 text-emerald-800'
      : confidence === 'medium'
      ? 'bg-amber-100 text-amber-800'
      : 'bg-rose-100 text-rose-800';
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${styles}`}
      title={sourceNote}
    >
      {confidence}
    </span>
  );
}

function updateField<T>(
  current: ExtractedField<T>,
  newValue: T,
): ExtractedField<T> {
  return {
    ...current,
    originalAiValue: current.editedByClerk ? current.originalAiValue : current.value,
    value: newValue,
    editedByClerk: true,
    confidence: 'high',
    confusion: current.confusion ? { ...current.confusion, resolved: true } : undefined,
  };
}

export function ExtractedFieldsEditor({
  invoice,
  activeConfusionKey = null,
  onChange,
}: ExtractedFieldsEditorProps) {
  const handleText = (
    key:
      | 'vendorName'
      | 'vendorTaxId'
      | 'vendorBankAccount'
      | 'invoiceNumber'
      | 'purchaseOrderNumber'
      | 'invoiceDate'
      | 'dueDate'
      | 'currency'
      | 'paymentTerms',
    label: string,
    val: string,
  ) => {
    onChange(
      {
        ...invoice,
        [key]: updateField(invoice[key], val),
      },
      label,
    );
  };

  const handleNumber = (
    key: 'subtotal' | 'taxAmount' | 'totalAmount',
    label: string,
    raw: string,
  ) => {
    const parsed = raw.trim() === '' ? null : Number(raw);
    const nextVal = parsed !== null && Number.isNaN(parsed) ? invoice[key].value : parsed;
    onChange(
      {
        ...invoice,
        [key]: updateField(invoice[key], nextVal),
      },
      label,
    );
  };

  const handleLineChange = (
    id: string,
    patch: Partial<LineItem>,
  ) => {
    const nextLines = invoice.lineItems.map((li) => {
      if (li.id !== id) return li;
      const merged = { ...li, ...patch };
      return merged;
    });
    onChange({ ...invoice, lineItems: nextLines }, 'Line Items');
  };

  const handleAddLine = () => {
    const nextLines: LineItem[] = [
      ...invoice.lineItems,
      {
        id: `li-${Date.now()}`,
        description: '',
        quantity: 1,
        unitPrice: 0,
        taxRate: 10,
        lineTotal: 0,
        confidence: 'high',
      },
    ];
    onChange({ ...invoice, lineItems: nextLines }, 'Added Line Item');
  };

  const handleDeleteLine = (id: string) => {
    const nextLines = invoice.lineItems.filter((li) => li.id !== id);
    onChange({ ...invoice, lineItems: nextLines }, 'Removed Line Item');
  };

  const textFields: Array<{
    key:
      | 'vendorName'
      | 'vendorTaxId'
      | 'invoiceNumber'
      | 'purchaseOrderNumber'
      | 'invoiceDate'
      | 'dueDate'
      | 'vendorBankAccount'
      | 'paymentTerms'
      | 'currency';
    label: string;
    placeholder?: string;
    colSpan?: boolean;
  }> = [
    { key: 'vendorName', label: 'Supplier / Vendor Name', placeholder: 'e.g. GreenSpace Parks Pty Ltd', colSpan: true },
    { key: 'invoiceNumber', label: 'Invoice Number', placeholder: 'e.g. INV-2026-0418' },
    { key: 'purchaseOrderNumber', label: 'Purchase Order (PO)', placeholder: 'e.g. PO-88601' },
    { key: 'invoiceDate', label: 'Invoice Date', placeholder: 'YYYY-MM-DD' },
    { key: 'dueDate', label: 'Due Date', placeholder: 'YYYY-MM-DD' },
    { key: 'vendorTaxId', label: 'Vendor ABN / Tax ID', placeholder: 'e.g. 42 819 304 112' },
    { key: 'vendorBankAccount', label: 'Bank Account / BSB', placeholder: 'e.g. 062-104 / 2840 9112' },
    { key: 'paymentTerms', label: 'Payment Terms', placeholder: 'e.g. Net 30' },
    { key: 'currency', label: 'Currency', placeholder: 'AUD' },
  ];

  const sumOfLines = roundMoney(
    invoice.lineItems.reduce((acc, item) => acc + (item.lineTotal ?? 0), 0),
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Extracted Invoice Fields</h3>
          <p className="text-xs text-slate-500">
            Edit any flagged field below — verification checks update automatically.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label className="text-slate-600 font-medium">Doc Type:</label>
          <select
            value={invoice.documentType}
            onChange={(e) =>
              onChange(
                {
                  ...invoice,
                  documentType: e.target.value as ExtractedInvoice['documentType'],
                },
                'Document Type',
              )
            }
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
          >
            <option value="invoice">Tax Invoice</option>
            <option value="credit_note">Credit Note</option>
            <option value="unknown">Unknown</option>
          </select>
        </div>
      </div>

      {/* Header Fields Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {textFields.map(({ key, label, placeholder, colSpan }) => {
          const field = invoice[key];
          const isConfusedFocus = activeConfusionKey === key;
          const highlight = isConfusedFocus
            ? 'border-rose-500 ring-2 ring-amber-300 bg-amber-50/60'
            : field.confidence === 'low'
            ? 'border-rose-300 bg-rose-50/40'
            : field.confidence === 'medium'
            ? 'border-amber-300 bg-amber-50/30'
            : 'border-slate-300 bg-white';
          return (
            <div key={key} className={colSpan ? 'sm:col-span-2' : ''}>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">{label}</label>
                <ConfidencePill
                  confidence={field.confidence}
                  edited={field.editedByClerk}
                  sourceNote={field.sourceNote}
                />
              </div>
              <input
                type="text"
                value={field.value}
                placeholder={placeholder}
                onChange={(e) => handleText(key, label, e.target.value)}
                className={`w-full rounded-lg border px-2.5 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500 ${highlight}`}
              />
              {field.editedByClerk && field.originalAiValue !== undefined && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Original AI reading: <span className="font-mono">{String(field.originalAiValue || '—')}</span>
                </p>
              )}
              {!field.editedByClerk && field.sourceNote && (
                <p className="mt-0.5 text-[11px] text-slate-500">{field.sourceNote}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* Line Items */}
      <div className="pt-2 border-t border-slate-200">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Line Items ({invoice.lineItems.length})
            {invoice.lineItems.length > 0 && (
              <span className="ml-2 font-normal text-slate-500">
                Sum: ${sumOfLines.toFixed(2)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddLine}
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900 px-2 py-1 rounded hover:bg-sky-50"
          >
            <Plus className="w-3.5 h-3.5" /> Add line
          </button>
        </div>

        {invoice.lineItems.length === 0 ? (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
            No structured line items were extracted. Add lines manually if needed or verify totals directly against the document viewer.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="text-left font-semibold px-2.5 py-2">Description</th>
                  <th className="text-right font-semibold px-2 py-2 w-16">Qty</th>
                  <th className="text-right font-semibold px-2 py-2 w-24">Unit Price</th>
                  <th className="text-right font-semibold px-2 py-2 w-24">Line Total</th>
                  <th className="text-center font-semibold px-2 py-2 w-10">Math</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoice.lineItems.map((item) => (
                  <tr key={item.id} className={item.mathValid === false ? 'bg-rose-50/70' : ''}>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => handleLineChange(item.id, { description: e.target.value })}
                        className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:border-sky-500 focus:bg-white rounded px-1.5 py-1 text-slate-900 focus:outline-none"
                      />
                      {item.mathNote && (
                        <div className="text-[10px] text-rose-700 px-1.5 mt-0.5">{item.mathNote}</div>
                      )}
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="number"
                        step="any"
                        value={item.quantity ?? ''}
                        onChange={(e) =>
                          handleLineChange(item.id, {
                            quantity: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full text-right tabular-nums bg-transparent border border-transparent hover:border-slate-300 focus:border-sky-500 focus:bg-white rounded px-1 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={item.unitPrice ?? ''}
                        onChange={(e) =>
                          handleLineChange(item.id, {
                            unitPrice: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full text-right tabular-nums bg-transparent border border-transparent hover:border-slate-300 focus:border-sky-500 focus:bg-white rounded px-1 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={item.lineTotal ?? ''}
                        onChange={(e) =>
                          handleLineChange(item.id, {
                            lineTotal: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full text-right font-medium tabular-nums bg-transparent border border-transparent hover:border-slate-300 focus:border-sky-500 focus:bg-white rounded px-1 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="text-center px-1.5 py-1.5">
                      {item.mathValid === false ? (
                        <span title={item.mathNote} className="inline-flex text-rose-600">
                          <AlertTriangle className="w-4 h-4" />
                        </span>
                      ) : (
                        <span title="Qty × Unit Price matches Line Total" className="inline-flex text-emerald-600">
                          <Check className="w-4 h-4" />
                        </span>
                      )}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteLine(item.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        title="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Totals Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
        {(
          [
            { key: 'subtotal', label: 'Subtotal' },
            { key: 'taxAmount', label: 'Tax / GST' },
            { key: 'totalAmount', label: 'Total Payable' },
          ] as const
        ).map(({ key, label }) => {
          const field = invoice[key];
          return (
            <div key={key}>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">{label}</label>
                <ConfidencePill
                  confidence={field.confidence}
                  edited={field.editedByClerk}
                  sourceNote={field.sourceNote}
                />
              </div>
              <input
                type="number"
                step="0.01"
                value={field.value ?? ''}
                onChange={(e) => handleNumber(key, label, e.target.value)}
                className={`w-full rounded-lg border px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                  key === 'totalAmount' ? 'bg-slate-50 border-slate-400 text-slate-950' : 'border-slate-300'
                }`}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
