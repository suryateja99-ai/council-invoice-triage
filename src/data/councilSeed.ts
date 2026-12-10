import type { LedgerEntry, PolicySettings } from '../types/invoice';

export const GEMINI_API_KEY =
  import.meta.env.VITE_GEMINI_API_KEY ||
  'AQ.Ab8RN6If6INDvYG_WADl73hAdvAhASzd2O5zA0yiqtWXU4Ag6g';

export const DEFAULT_POLICY_SETTINGS: PolicySettings = {
  clerkApprovalLimit: 5000,
  roundingTolerance: 0.03,
  staleInvoiceDays: 180,
  nearDuplicateDateWindowDays: 5,
  duplicateLookbackDays: 5,
  duplicateApiEndpoint: '',
  requirePurchaseOrder: true,
  aiProvider: 'gemini',
  fallbackAiProvider: 'local_ocr',
  geminiModel: 'gemini-3.5-flash',
  cloudSyncUrl: '',
  cloudSyncToken: '',
};

export const SEED_LEDGER_ENTRIES: LedgerEntry[] = [];
