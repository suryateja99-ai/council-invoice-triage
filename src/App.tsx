import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileUp,
  History,
  Landmark,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { DocumentViewer } from './components/DocumentViewer';
import { ExtractedFieldsEditor } from './components/ExtractedFieldsEditor';
import { LastFiveHistory } from './components/LastFiveHistory';
import { LedgerPanel } from './components/LedgerPanel';
import { SettingsModal } from './components/SettingsModal';
import { TriageSummary } from './components/TriageSummary';
import {
  DEFAULT_POLICY_SETTINGS,
  SEED_LEDGER_ENTRIES,
} from './data/councilSeed';
import { getActiveConfusions } from './engine/confusionDetector';
import { processInvoiceFile } from './engine/documentProcessor';
import { buildAuditJson, buildPaymentCsv, downloadTextFile } from './engine/exportUtils';
import {
  idbGet,
  idbSet,
  pullCloudWorkspace,
  pushCloudWorkspace,
  type PersistedWorkspaceState,
} from './engine/storage';
import { verifyInvoice } from './engine/verifyInvoice';
import type {
  ExtractedInvoice,
  InvoiceReviewItem,
  LedgerEntry,
  PolicySettings,
  ReviewStatus,
} from './types/invoice';

const STORAGE_KEYS = {
  ledger: 'civicledger_ap_ledger_v3',
  settings: 'civicledger_ap_settings_v5',
};

// Clear any legacy demo seed or old provider settings caches
try {
  localStorage.removeItem('civicledger_ap_ledger_v1');
  localStorage.removeItem('civicledger_ap_ledger_v2');
  localStorage.removeItem('civicledger_ap_vendors_v3');
  localStorage.removeItem('civicledger_ap_settings_v1');
  localStorage.removeItem('civicledger_ap_settings_v2');
  localStorage.removeItem('civicledger_ap_settings_v3');
  localStorage.removeItem('civicledger_ap_settings_v4');
} catch {
  // Ignore storage access errors
}

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    if (
      typeof fallback === 'object' &&
      fallback !== null &&
      !Array.isArray(fallback) &&
      typeof parsed === 'object' &&
      parsed !== null
    ) {
      return { ...fallback, ...parsed };
    }
    return parsed;
  } catch {
    return fallback;
  }
}

type ActiveTab = 'review' | 'ledger';

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('review');
  const [ledger, setLedger] = useState<LedgerEntry[]>(() =>
    loadStored(STORAGE_KEYS.ledger, SEED_LEDGER_ENTRIES),
  );
  const [settings, setSettings] = useState<PolicySettings>(() =>
    loadStored(STORAGE_KEYS.settings, DEFAULT_POLICY_SETTINGS),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [queue, setQueue] = useState<InvoiceReviewItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeConfusionKey, setActiveConfusionKey] = useState<string | null>(null);
  const [processingMsg, setProcessingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [cloudStatus, setCloudStatus] = useState<string | null>(null);
  const [overrideInput, setOverrideInput] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const hydratedRef = useRef(false);
  const lastUpdatedAtRef = useRef<string>('');

  // Hydrate complete workspace (queue, previews, ledger, settings) from IndexedDB + optional Cloud Sync
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      const localState = await idbGet<PersistedWorkspaceState>('workspace_v1');
      if (cancelled) return;

      let activeSettings = loadStored(STORAGE_KEYS.settings, DEFAULT_POLICY_SETTINGS);
      if (localState) {
        if (Array.isArray(localState.ledger)) setLedger(localState.ledger);
        if (Array.isArray(localState.queue)) setQueue(localState.queue);
        if (localState.settings) {
          activeSettings = { ...DEFAULT_POLICY_SETTINGS, ...localState.settings };
          setSettings(activeSettings);
        }
        if (localState.selectedId) setSelectedId(localState.selectedId);
        if (localState.updatedAt) lastUpdatedAtRef.current = localState.updatedAt;
      }

      if (activeSettings.cloudSyncUrl.trim()) {
        try {
          const remote = await pullCloudWorkspace(
            activeSettings.cloudSyncUrl,
            activeSettings.cloudSyncToken,
          );
          if (!cancelled && remote && (!lastUpdatedAtRef.current || (remote.updatedAt ?? '') > lastUpdatedAtRef.current)) {
            if (Array.isArray(remote.ledger)) setLedger(remote.ledger);
            if (Array.isArray(remote.queue)) setQueue(remote.queue);
            if (remote.settings) setSettings({ ...DEFAULT_POLICY_SETTINGS, ...remote.settings });
            if (remote.selectedId) setSelectedId(remote.selectedId);
            if (remote.updatedAt) lastUpdatedAtRef.current = remote.updatedAt;
            setCloudStatus(`Synced from cloud (${new Date().toLocaleTimeString()})`);
          }
        } catch (err) {
          if (!cancelled) {
            setCloudStatus(err instanceof Error ? err.message : 'Cloud sync load failed');
          }
        }
      }

      hydratedRef.current = true;
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist complete workspace to IndexedDB + localStorage + optional Cloud Sync
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ledger, JSON.stringify(ledger));
    } catch {
      // Ignore storage quota issues
    }
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }

    if (!hydratedRef.current) return;

    const nowIso = new Date().toISOString();
    lastUpdatedAtRef.current = nowIso;
    const snapshot: PersistedWorkspaceState = {
      ledger,
      queue,
      settings,
      selectedId,
      updatedAt: nowIso,
    };

    void idbSet('workspace_v1', snapshot);

    if (!settings.cloudSyncUrl.trim()) return;
    const timer = window.setTimeout(() => {
      void pushCloudWorkspace(settings.cloudSyncUrl, settings.cloudSyncToken, snapshot)
        .then(() => setCloudStatus(`Saved to cloud (${new Date().toLocaleTimeString()})`))
        .catch((err) =>
          setCloudStatus(err instanceof Error ? err.message : 'Cloud sync save failed'),
        );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [ledger, queue, settings, selectedId]);

  // Derive live triage results for pending items whenever ledger or policy settings change
  const effectiveQueue = useMemo(
    () =>
      queue.map((item) => {
        if (item.reviewStatus !== 'pending_review') return item;
        return {
          ...item,
          triage: verifyInvoice({
            invoice: item.extracted,
            fileSha256: item.fileSha256,
            ledger,
            policy: settings,
          }),
        };
      }),
    [queue, ledger, settings],
  );

  const selectedItem = useMemo(
    () => effectiveQueue.find((item) => item.id === selectedId) ?? effectiveQueue[0] ?? null,
    [effectiveQueue, selectedId],
  );

  const handleFiles = async (files: FileList | File[]) => {
    const fileArr = Array.from(files).filter((f) =>
      f.type === 'application/pdf' ||
      f.type.startsWith('image/') ||
      /\.(pdf|png|jpg|jpeg|webp)$/i.test(f.name),
    );
    if (fileArr.length === 0) {
      setErrorMsg('Please upload a PDF or image scan (PNG, JPG, WebP).');
      return;
    }

    setErrorMsg(null);
    let newestId: string | null = null;

    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      try {
        setProcessingMsg(`Processing ${file.name} (${i + 1}/${fileArr.length})...`);
        const item = await processInvoiceFile({
          file,
          ledger,
          policy: settings,
          onProgress: (stage) => setProcessingMsg(`${file.name}: ${stage}`),
        });
        newestId = item.id;
        setQueue((prev) => [item, ...prev]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to process invoice';
        setErrorMsg(`${file.name}: ${msg}`);
      }
    }

    if (newestId) {
      setSelectedId(newestId);
      setActiveConfusionKey(null);
      setOverrideInput('');
      setDecisionError(null);
      setActiveTab('review');
    }
    setProcessingMsg(null);
  };

  const handleFieldsEdited = (updated: ExtractedInvoice, changedLabel: string) => {
    if (!selectedItem) return;
    const nextTriage = verifyInvoice({
      invoice: updated,
      fileSha256: selectedItem.fileSha256,
      ledger,
      policy: settings,
    });
    const nowIso = new Date().toISOString();

    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== selectedItem.id) return item;
        return {
          ...item,
          extracted: updated,
          triage: nextTriage,
          auditTrail: [
            ...item.auditTrail,
            {
              timestamp: nowIso,
              actor: 'AP Clerk',
              action: 'FIELD_EDITED',
              detail: `Updated ${changedLabel} — new verdict: ${nextTriage.verdict} (${nextTriage.trustScore}/100)`,
            },
          ],
        };
      }),
    );
  };

  const handleResolveConfusion = (fieldKey: string, chosenValue?: string) => {
    if (!selectedItem) return;
    const ext = selectedItem.extracted;
    const updated: ExtractedInvoice = { ...ext };

    const markResolvedText = (key: 'vendorName' | 'vendorTaxId' | 'vendorBankAccount' | 'invoiceNumber' | 'purchaseOrderNumber' | 'invoiceDate' | 'dueDate') => {
      const curr = ext[key];
      updated[key] = {
        ...curr,
        originalAiValue: curr.editedByClerk ? curr.originalAiValue : curr.value,
        value: chosenValue !== undefined ? chosenValue : curr.value,
        editedByClerk: chosenValue !== undefined && chosenValue !== curr.value ? true : curr.editedByClerk,
        confidence: 'high',
        confusion: curr.confusion ? { ...curr.confusion, resolved: true } : undefined,
      };
    };

    const markResolvedNumber = (key: 'subtotal' | 'taxAmount' | 'totalAmount') => {
      const curr = ext[key];
      const numVal = chosenValue !== undefined ? Number(chosenValue.replace(/[$,]/g, '')) : curr.value;
      updated[key] = {
        ...curr,
        originalAiValue: curr.editedByClerk ? curr.originalAiValue : curr.value,
        value: numVal !== null && !Number.isNaN(numVal) ? numVal : curr.value,
        editedByClerk: chosenValue !== undefined ? true : curr.editedByClerk,
        confidence: 'high',
        confusion: curr.confusion ? { ...curr.confusion, resolved: true } : undefined,
      };
    };

    if (
      fieldKey === 'vendorName' ||
      fieldKey === 'vendorTaxId' ||
      fieldKey === 'vendorBankAccount' ||
      fieldKey === 'invoiceNumber' ||
      fieldKey === 'purchaseOrderNumber' ||
      fieldKey === 'invoiceDate' ||
      fieldKey === 'dueDate'
    ) {
      markResolvedText(fieldKey);
    } else if (fieldKey === 'subtotal' || fieldKey === 'taxAmount' || fieldKey === 'totalAmount') {
      markResolvedNumber(fieldKey);
    }

    const nextTriage = verifyInvoice({
      invoice: updated,
      fileSha256: selectedItem.fileSha256,
      ledger,
      policy: settings,
    });
    const nowIso = new Date().toISOString();

    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== selectedItem.id) return item;
        return {
          ...item,
          extracted: updated,
          triage: nextTriage,
          auditTrail: [
            ...item.auditTrail,
            {
              timestamp: nowIso,
              actor: 'AP Clerk',
              action: 'CONFUSION_CONFIRMED',
              detail: chosenValue !== undefined
                ? `Confirmed ${fieldKey} as "${chosenValue}"`
                : `Marked ${fieldKey} checked`,
            },
          ],
        };
      }),
    );
    setActiveConfusionKey(null);
  };

  const handleDecision = (nextStatus: ReviewStatus) => {
    if (!selectedItem) return;
    const needsOverride =
      nextStatus === 'approved' && selectedItem.triage.verdict !== 'SAFE_TO_APPROVE';

    if (needsOverride && overrideInput.trim().length < 5) {
      setDecisionError(
        'Please enter a brief override justification (min 5 characters) before approving a flagged or held invoice.',
      );
      return;
    }

    setDecisionError(null);
    const nowIso = new Date().toISOString();
    const actionLabel =
      nextStatus === 'approved'
        ? needsOverride
          ? 'APPROVED_WITH_OVERRIDE'
          : 'APPROVED_FOR_PAYMENT'
        : nextStatus === 'flagged_for_supervisor'
        ? 'ESCALATED_TO_SUPERVISOR'
        : 'REJECTED_AS_DUPLICATE';

    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== selectedItem.id) return item;
        return {
          ...item,
          reviewStatus: nextStatus,
          overrideReason: needsOverride ? overrideInput.trim() : item.overrideReason,
          auditTrail: [
            ...item.auditTrail,
            {
              timestamp: nowIso,
              actor: 'AP Clerk',
              action: actionLabel,
              detail: needsOverride
                ? `Override reason: ${overrideInput.trim()}`
                : `Marked ${nextStatus.replace(/_/g, ' ')}`,
            },
          ],
        };
      }),
    );

    if (nextStatus === 'approved') {
      const e = selectedItem.extracted;
      const newEntry: LedgerEntry = {
        id: `led-${Date.now()}`,
        vendorName: e.vendorName.value || 'Unknown Supplier',
        vendorTaxId: e.vendorTaxId.value || undefined,
        invoiceNumber: e.invoiceNumber.value || selectedItem.fileName,
        purchaseOrderNumber: e.purchaseOrderNumber.value || undefined,
        invoiceDate: e.invoiceDate.value || nowIso.slice(0, 10),
        totalAmount: e.totalAmount.value ?? 0,
        currency: e.currency.value || 'AUD',
        status: 'queued_for_payment',
        triageCategory:
          selectedItem.triage.verdict === 'SAFE_TO_APPROVE'
            ? 'safe_to_approve'
            : selectedItem.triage.verdict === 'NEEDS_HUMAN_LOOK'
            ? 'needs_human_look'
            : 'hold_duplicate',
        aiConfidenceScore: selectedItem.triage.categoryScores.overallAiConfidence,
        processedAt: nowIso,
        processedBy: 'AP Clerk (CivicLedger)',
        fileSha256: selectedItem.fileSha256,
        notes: needsOverride ? `Override: ${overrideInput.trim()}` : 'Approved via Triage Desk',
      };
      setLedger((prev) => [newEntry, ...prev]);
    }

    setOverrideInput('');
  };

  const handleExportBackup = () => {
    const snapshot: PersistedWorkspaceState = {
      ledger,
      queue,
      settings,
      selectedId,
      updatedAt: new Date().toISOString(),
    };
    downloadTextFile(
      `civicledger-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json',
    );
    setCloudStatus('Downloaded full workspace backup JSON.');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<PersistedWorkspaceState>;
      if (Array.isArray(parsed.ledger)) setLedger(parsed.ledger);
      if (Array.isArray(parsed.queue)) setQueue(parsed.queue);
      if (parsed.settings) setSettings({ ...DEFAULT_POLICY_SETTINGS, ...parsed.settings });
      if (parsed.selectedId !== undefined) setSelectedId(parsed.selectedId);
      setCloudStatus(`Restored workspace from ${file.name}.`);
    } catch (err) {
      setCloudStatus(err instanceof Error ? err.message : 'Invalid workspace backup JSON');
    }
  };

  const handleSyncNow = async () => {
    if (!settings.cloudSyncUrl.trim()) return;
    setCloudStatus('Syncing with cloud...');
    try {
      const remote = await pullCloudWorkspace(settings.cloudSyncUrl, settings.cloudSyncToken);
      if (remote && (remote.updatedAt ?? '') > lastUpdatedAtRef.current) {
        if (Array.isArray(remote.ledger)) setLedger(remote.ledger);
        if (Array.isArray(remote.queue)) setQueue(remote.queue);
        if (remote.settings) setSettings({ ...DEFAULT_POLICY_SETTINGS, ...remote.settings });
        if (remote.selectedId) setSelectedId(remote.selectedId);
        lastUpdatedAtRef.current = remote.updatedAt ?? new Date().toISOString();
        setCloudStatus(`Pulled newer workspace from cloud (${new Date().toLocaleTimeString()})`);
      } else {
        const snapshot: PersistedWorkspaceState = {
          ledger,
          queue,
          settings,
          selectedId,
          updatedAt: new Date().toISOString(),
        };
        await pushCloudWorkspace(settings.cloudSyncUrl, settings.cloudSyncToken, snapshot);
        setCloudStatus(`Pushed workspace to cloud (${new Date().toLocaleTimeString()})`);
      }
    } catch (err) {
      setCloudStatus(err instanceof Error ? err.message : 'Cloud sync failed');
    }
  };

  const approvedCount = effectiveQueue.filter((q) => q.reviewStatus === 'approved').length;
  const activeProviderLabel =
    settings.aiProvider === 'gemini'
      ? `Gemini (${settings.geminiModel})`
      : 'Local PDF/OCR (Offline)';

  return (
    <div className="min-h-screen flex flex-col bg-slate-100/80 text-slate-900">
      {/* Top Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 rounded-lg bg-sky-500 text-slate-950 shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-sm sm:text-base truncate">
                  CivicLedger AP
                </span>
                <span className="hidden md:inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-800 text-sky-300 border border-slate-700">
                  City Council Invoice Triage
                </span>
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('review')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors ${
                activeTab === 'review' ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              Review Desk
              {effectiveQueue.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-black/20 text-[10px] tabular-nums">
                  {effectiveQueue.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors ${
                activeTab === 'ledger' ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Ledger ({ledger.length})
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 shrink-0"
          >
            <Sliders className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">{activeProviderLabel}</span>
            <span className="sm:hidden">Settings</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {activeTab === 'ledger' && (
          <LedgerPanel
            ledger={ledger}
            onClearLedger={() => setLedger([])}
          />
        )}

        {activeTab === 'review' && (
          <>
            {/* Upload Dropzone */}
            <section>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (e.dataTransfer.files.length > 0) {
                    void handleFiles(e.dataTransfer.files);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-xl border-2 border-dashed p-5 cursor-pointer transition-colors flex items-center gap-4 bg-white ${
                  dragActive
                    ? 'border-sky-500 bg-sky-50'
                    : 'border-slate-300 hover:border-sky-400 hover:bg-slate-50/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void handleFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div className="p-3 rounded-xl bg-sky-100 text-sky-700 shrink-0">
                  {processingMsg ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <FileUp className="w-6 h-6" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900">
                    {processingMsg || 'Upload Supplier Invoice (PDF or Scan)'}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Drop PDFs or PNG/JPG scans here, or click to browse. Each upload calls the Duplicate Comparison API, checks math &amp; bank details, and scores AI category confidence.
                  </p>
                </div>
              </div>
            </section>

            {errorMsg && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-900 flex items-center justify-between">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-rose-700 underline ml-4"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Queue Strip + Batch Export */}
            {effectiveQueue.length > 0 && (
              <section className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                    Queue:
                  </span>
                  {effectiveQueue.map((item) => {
                    const active = selectedItem?.id === item.id;
                    const verdictDot =
                      item.triage.verdict === 'SAFE_TO_APPROVE'
                        ? 'bg-emerald-500'
                        : item.triage.verdict === 'NEEDS_HUMAN_LOOK'
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(item.id);
                          setOverrideInput('');
                          setDecisionError(null);
                        }}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium shrink-0 transition-colors ${
                          active
                            ? 'border-sky-500 bg-sky-50 text-sky-950 font-semibold'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${verdictDot}`} />
                        <span className="truncate max-w-[160px]">
                          {item.extracted.invoiceNumber.value || item.fileName}
                        </span>
                        {item.reviewStatus !== 'pending_review' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 uppercase font-bold">
                            {item.reviewStatus === 'approved'
                              ? 'Approved'
                              : item.reviewStatus === 'rejected_duplicate'
                              ? 'Rejected'
                              : 'Escalated'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setQueue([]);
                      setSelectedId(null);
                      setActiveConfusionKey(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium"
                  >
                    Clear Queue
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = approvedCount > 0 ? effectiveQueue.filter((q) => q.reviewStatus === 'approved') : effectiveQueue;
                      downloadTextFile(
                        `council-ap-export-${new Date().toISOString().slice(0, 10)}.csv`,
                        buildPaymentCsv(target),
                        'text/csv;charset=utf-8',
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Export {approvedCount > 0 ? `Approved (${approvedCount})` : 'Queue'} CSV
                  </button>
                </div>
              </section>
            )}

            {/* Categorized Last 5 Invoices History */}
            <LastFiveHistory
              queue={effectiveQueue}
              ledger={ledger}
              onSelectQueueItem={(id) => {
                setSelectedId(id);
                setActiveConfusionKey(null);
              }}
            />

            {/* Empty State or Split-Screen Verification Workspace */}
            {!selectedItem ? (
              <section className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center shadow-2xs">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center mb-4">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h1 className="text-lg font-bold text-slate-900">
                  Invoice Triage &amp; Duplicate Prevention Desk
                </h1>
                <p className="text-sm text-slate-600 max-w-xl mx-auto mt-2">
                  Upload any supplier PDF or scanned image above to see structured field extraction, AI confusion pinpointing, category confidence scores, and duplicate JSON comparison side-by-side.
                </p>
              </section>
            ) : (
              <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* Left Pane: Document Viewer */}
                <div className="xl:col-span-5 xl:sticky xl:top-20">
                  <DocumentViewer
                    fileName={selectedItem.fileName}
                    fileSha256={selectedItem.fileSha256}
                    pageDataUrls={selectedItem.pageDataUrls}
                    rawTextPreview={selectedItem.rawTextPreview}
                    confusions={getActiveConfusions(selectedItem.extracted)}
                    activeConfusionKey={
                      activeConfusionKey ??
                      getActiveConfusions(selectedItem.extracted)[0]?.fieldKey ??
                      null
                    }
                    onSelectConfusion={(k) => setActiveConfusionKey(k)}
                  />
                </div>

                {/* Right Pane: Verdict + Editable Fields + Clerk Decision */}
                <div className="xl:col-span-7 space-y-4">
                  <TriageSummary
                    triage={selectedItem.triage}
                    extracted={selectedItem.extracted}
                    engineLabel={selectedItem.engineLabel}
                    activeConfusionKey={
                      activeConfusionKey ??
                      getActiveConfusions(selectedItem.extracted)[0]?.fieldKey ??
                      null
                    }
                    onFocusConfusion={(k) => setActiveConfusionKey(k)}
                    onResolveConfusion={handleResolveConfusion}
                  />

                  <ExtractedFieldsEditor
                    invoice={selectedItem.extracted}
                    activeConfusionKey={activeConfusionKey}
                    onChange={handleFieldsEdited}
                  />

                  {/* Clerk Decision & Audit Trail */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">Clerk Decision &amp; Payment Export</h3>
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${selectedItem.extracted.invoiceNumber.value || 'invoice'}-audit.json`,
                            buildAuditJson(selectedItem),
                            'application/json',
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900"
                      >
                        <Download className="w-3.5 h-3.5" /> Download Audit JSON
                      </button>
                    </div>

                    {selectedItem.reviewStatus !== 'pending_review' ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-slate-800">
                          <FileCheck2 className="w-4 h-4 text-sky-600" />
                          Status: {selectedItem.reviewStatus.replace(/_/g, ' ').toUpperCase()}
                          {selectedItem.overrideReason && (
                            <span className="font-normal text-slate-600">
                              — Override note: “{selectedItem.overrideReason}”
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setQueue((prev) =>
                              prev.map((q) =>
                                q.id === selectedItem.id ? { ...q, reviewStatus: 'pending_review' } : q,
                              ),
                            )
                          }
                          className="text-sky-700 hover:underline font-medium"
                        >
                          Re-open Review
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Clerk Notes {selectedItem.triage.verdict !== 'SAFE_TO_APPROVE' && '(Required if overriding warning/hold to Approve)'}
                          </label>
                          <input
                            type="text"
                            value={overrideInput}
                            onChange={(e) => {
                              setOverrideInput(e.target.value);
                              if (decisionError) setDecisionError(null);
                            }}
                            placeholder={
                              selectedItem.triage.verdict === 'SAFE_TO_APPROVE'
                                ? 'Optional approval note...'
                                : 'Explain why this warning/hold is safe to approve (e.g. Verified PO & supplier callback)...'
                            }
                            aria-invalid={Boolean(decisionError)}
                            className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none focus:ring-2 ${
                              decisionError
                                ? 'border-rose-400 bg-rose-50/50 focus:ring-rose-500'
                                : 'border-slate-300 focus:ring-sky-500'
                            }`}
                          />
                          {decisionError && (
                            <p
                              role="alert"
                              className="mt-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 flex items-center gap-1.5"
                            >
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>{decisionError}</span>
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleDecision('approved')}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white shadow-xs ${
                              selectedItem.triage.verdict === 'SAFE_TO_APPROVE'
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-amber-600 hover:bg-amber-700'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {selectedItem.triage.verdict === 'SAFE_TO_APPROVE'
                              ? 'Approve & Queue for Payment'
                              : 'Override & Approve for Payment'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDecision('flagged_for_supervisor')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
                          >
                            <AlertTriangle className="w-4 h-4 text-amber-600" />
                            Escalate to Supervisor
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDecision('rejected_duplicate')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold"
                          >
                            <Ban className="w-4 h-4" />
                            Reject / Duplicate
                          </button>
                        </div>

                        {selectedItem.triage.verdict === 'HOLD' && (
                          <div className="flex items-center gap-1.5 text-[11px] text-rose-700">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            Approving a HELD invoice logs a formal audit override and adds it to the payment ledger.
                          </div>
                        )}
                      </div>
                    )}

                    {/* Audit Trail */}
                    <div className="pt-3 border-t border-slate-200">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                        <History className="w-3.5 h-3.5" /> Audit Trail
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto text-[11px]">
                        {selectedItem.auditTrail.map((ev, idx) => (
                          <div key={idx} className="flex items-start justify-between gap-2 text-slate-600">
                            <div>
                              <span className="font-semibold text-slate-800">{ev.action}</span>
                              <span className="mx-1.5">•</span>
                              <span>{ev.detail}</span>
                            </div>
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              {ev.timestamp.slice(11, 19)}Z
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        cloudStatus={cloudStatus}
        onSave={setSettings}
        onExportBackup={handleExportBackup}
        onImportBackup={(file) => void handleImportBackup(file)}
        onSyncNow={() => void handleSyncNow()}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}

export default App;
