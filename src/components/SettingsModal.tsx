import { useRef } from 'react';
import { Cloud, Cpu, Download, Sliders, Upload, X } from 'lucide-react';
import type { PolicySettings } from '../types/invoice';

interface SettingsModalProps {
  open: boolean;
  settings: PolicySettings;
  cloudStatus: string | null;
  onSave: (next: PolicySettings) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onSyncNow: () => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  settings,
  cloudStatus,
  onSave,
  onExportBackup,
  onImportBackup,
  onSyncNow,
  onClose,
}: SettingsModalProps) {
  const backupInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const update = <K extends keyof PolicySettings>(key: K, value: PolicySettings[K]) => {
    onSave({ ...settings, [key]: value });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">AI Engine &amp; Council Policy Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm">
          {/* AI Extraction Provider */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-xs uppercase tracking-wider">
              <Cpu className="w-4 h-4 text-sky-600" /> Extraction Engine
            </div>

            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  {
                    id: 'gemini',
                    title: 'Google Gemini Multimodal Vision AI (Pre-configured)',
                    desc: 'Reads complex invoice layouts, tables & skewed scans using the built-in Gemini API configuration.',
                  },
                  {
                    id: 'local_ocr',
                    title: 'Local PDF Text + Tesseract OCR (Offline / Private)',
                    desc: 'Runs 100% in your browser. No documents leave your machine.',
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                    settings.aiProvider === opt.id
                      ? 'border-sky-500 bg-sky-50/60'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="aiProvider"
                    checked={settings.aiProvider === opt.id}
                    onChange={() => update('aiProvider', opt.id)}
                    className="mt-1"
                  />
                  <div>
                    <div className="font-semibold text-slate-900 text-xs">{opt.title}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {(settings.aiProvider === 'gemini' || settings.fallbackAiProvider === 'gemini') && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">Gemini Model:</label>
                <select
                  value={settings.geminiModel}
                  onChange={(e) => update('geminiModel', e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                >
                  <option value="gemini-3.5-flash">gemini-3.5-flash (Recommended)</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fastest)</option>
                  <option value="gemini-3-flash-preview">gemini-3-flash-preview</option>
                  <option value="gemini-3.8-flash">gemini-3.8-flash</option>
                </select>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5">
              <label className="block font-semibold text-slate-800">
                Immediate Fallback AI Provider (if primary AI fails or goes down)
              </label>
              <select
                value={settings.fallbackAiProvider}
                onChange={(e) =>
                  update(
                    'fallbackAiProvider',
                    e.target.value as PolicySettings['fallbackAiProvider'],
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="local_ocr">Local PDF Text + Tesseract OCR (Always available)</option>
                <option value="gemini">Google Gemini Vision AI (then Local OCR)</option>
              </select>
            </div>
          </div>

          {/* Policy Thresholds */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="font-bold text-slate-900 text-xs uppercase tracking-wider">
              Council Approval &amp; Verification Rules
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Duplicate Lookback Window (Days, 0 = all)
                </label>
                <input
                  type="number"
                  min={0}
                  value={settings.duplicateLookbackDays}
                  onChange={(e) => update('duplicateLookbackDays', Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Clerk Approval Limit ($)
                </label>
                <input
                  type="number"
                  value={settings.clerkApprovalLimit}
                  onChange={(e) => update('clerkApprovalLimit', Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Rounding Tolerance ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={settings.roundingTolerance}
                  onChange={(e) => update('roundingTolerance', Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Near-Duplicate Amount Window (Days)
                </label>
                <input
                  type="number"
                  value={settings.nearDuplicateDateWindowDays}
                  onChange={(e) => update('nearDuplicateDateWindowDays', Number(e.target.value) || 5)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Optional External Duplicate Comparison API URL (leave blank for built-in JSON comparison)
                </label>
                <input
                  type="url"
                  value={settings.duplicateApiEndpoint}
                  onChange={(e) => update('duplicateApiEndpoint', e.target.value)}
                  placeholder="https://your-council-api.example.com/duplicates/compare"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 pt-1">
              <input
                type="checkbox"
                checked={settings.requirePurchaseOrder}
                onChange={(e) => update('requirePurchaseOrder', e.target.checked)}
              />
              Flag invoices missing a Purchase Order (PO) number as “Needs Human Look”
            </label>
          </div>

          {/* Persistence, Cloud Sync & Device Transfer */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-xs uppercase tracking-wider">
              <Cloud className="w-4 h-4 text-sky-600" /> Session &amp; Cross-Device Persistence
            </div>
            <p className="text-xs text-slate-600">
              All uploaded invoices, previews, edits, ledger records, and settings automatically persist in browser IndexedDB across page reloads. To sync automatically across different devices, connect a shared REST/Firebase JSON endpoint below or transfer via Workspace Backup.
            </p>

            <div className="grid grid-cols-1 gap-2.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Optional Cloud Workspace Sync URL (GET/PUT JSON, e.g. Firebase RTDB / REST store)
                </label>
                <input
                  type="url"
                  value={settings.cloudSyncUrl}
                  onChange={(e) => update('cloudSyncUrl', e.target.value)}
                  placeholder="https://your-project.firebaseio.com/civicledger/workspace.json"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              {settings.cloudSyncUrl.trim() && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Optional Bearer Auth Token
                  </label>
                  <input
                    type="password"
                    value={settings.cloudSyncToken}
                    onChange={(e) => update('cloudSyncToken', e.target.value)}
                    placeholder="Optional auth token..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {settings.cloudSyncUrl.trim() && (
                <button
                  type="button"
                  onClick={onSyncNow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                >
                  <Cloud className="w-3.5 h-3.5" /> Sync Now
                </button>
              )}
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> Export Full Workspace Backup
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
              >
                <Upload className="w-3.5 h-3.5" /> Restore Workspace Backup
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportBackup(file);
                  e.target.value = '';
                }}
              />
            </div>
            {cloudStatus && (
              <div className="text-[11px] font-medium text-sky-700">{cloudStatus}</div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
