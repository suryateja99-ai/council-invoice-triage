export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface DocumentBBox {
  page: number; // 1-based
  xPct: number; // 0-100
  yPct: number; // 0-100
  wPct: number; // 0-100
  hPct: number; // 0-100
}

export interface FieldConfusion {
  fieldKey: string;
  fieldLabel: string;
  snippet: string;
  question: string;
  alternatives: string[];
  bbox?: DocumentBBox;
  resolved?: boolean;
}

export interface ExtractedField<T> {
  value: T;
  confidence: ConfidenceLevel;
  sourceNote?: string;
  editedByClerk?: boolean;
  originalAiValue?: T;
  confusion?: FieldConfusion;
}

export interface LineItem {
  id: string;
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  taxRate: number | null;
  lineTotal: number | null;
  confidence: ConfidenceLevel;
  mathValid?: boolean;
  mathNote?: string;
}

export interface ExtractedInvoice {
  documentType: 'invoice' | 'credit_note' | 'unknown';
  vendorName: ExtractedField<string>;
  vendorTaxId: ExtractedField<string>;
  vendorBankAccount: ExtractedField<string>;
  invoiceNumber: ExtractedField<string>;
  purchaseOrderNumber: ExtractedField<string>;
  invoiceDate: ExtractedField<string>;
  dueDate: ExtractedField<string>;
  currency: ExtractedField<string>;
  paymentTerms: ExtractedField<string>;
  subtotal: ExtractedField<number | null>;
  taxAmount: ExtractedField<number | null>;
  totalAmount: ExtractedField<number | null>;
  lineItems: LineItem[];
  extractionNotes: string[];
}

export type TriageVerdict = 'SAFE_TO_APPROVE' | 'NEEDS_HUMAN_LOOK' | 'HOLD';

export type CheckSeverity = 'pass' | 'warn' | 'fail';

export interface VerificationCheck {
  id: string;
  category: 'duplicate' | 'math' | 'dates' | 'vendor' | 'confidence' | 'policy';
  label: string;
  severity: CheckSeverity;
  summary: string;
  details?: string;
}

export interface DuplicateMatch {
  ledgerEntryId: string;
  matchType: 'exact_invoice' | 'near_invoice_number' | 'same_vendor_amount_date' | 'file_hash';
  confidence: 'certain' | 'likely';
  matchedVendor: string;
  matchedInvoiceNumber: string;
  matchedDate: string;
  matchedTotal: number;
  matchedStatus: 'paid' | 'queued_for_payment' | 'rejected';
  explanation: string;
}

export interface DuplicateComparisonRecord {
  ledgerEntryId: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  matched: boolean;
  reason: string;
}

export interface DuplicateComparisonReport {
  comparedAt: string;
  endpoint: string;
  lookbackDays: number;
  invoicesScannedCount: number;
  uploadedSnapshot: {
    vendorName: string;
    invoiceNumber: string;
    invoiceDate: string;
    totalAmount: number | null;
    fileSha256: string;
  };
  matches: DuplicateMatch[];
  comparedRecords: DuplicateComparisonRecord[];
}

export interface CategoryConfidenceScores {
  vendor: number;
  identifiers: number;
  dates: number;
  financials: number;
  overallAiConfidence: number;
}

export interface TriageResult {
  verdict: TriageVerdict;
  headline: string;
  reasons: string[];
  checks: VerificationCheck[];
  duplicateMatches: DuplicateMatch[];
  duplicateReport?: DuplicateComparisonReport;
  categoryScores: CategoryConfidenceScores;
  computedLineSum: number | null;
  computedTotal: number | null;
  trustScore: number; // 0-100 summary metric
}

export interface LedgerEntry {
  id: string;
  vendorName: string;
  vendorTaxId?: string;
  invoiceNumber: string;
  purchaseOrderNumber?: string;
  invoiceDate: string;
  totalAmount: number;
  currency: string;
  status: 'paid' | 'queued_for_payment' | 'rejected';
  triageCategory?: 'safe_to_approve' | 'needs_human_look' | 'hold_duplicate';
  aiConfidenceScore?: number;
  processedAt: string;
  processedBy: string;
  fileSha256?: string;
  notes?: string;
}

export interface PolicySettings {
  clerkApprovalLimit: number;
  roundingTolerance: number;
  staleInvoiceDays: number;
  nearDuplicateDateWindowDays: number;
  duplicateLookbackDays: number;
  duplicateApiEndpoint: string;
  requirePurchaseOrder: boolean;
  aiProvider: 'local_ocr' | 'gemini';
  fallbackAiProvider: 'local_ocr' | 'gemini';
  geminiModel: string;
  cloudSyncUrl: string;
  cloudSyncToken: string;
}

export type ReviewStatus =
  | 'pending_review'
  | 'approved'
  | 'flagged_for_supervisor'
  | 'rejected_duplicate';

export interface AuditEvent {
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

export interface InvoiceReviewItem {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  fileSha256: string;
  uploadedAt: string;
  pageDataUrls: string[];
  rawTextPreview: string;
  engineLabel: string;
  extracted: ExtractedInvoice;
  triage: TriageResult;
  reviewStatus: ReviewStatus;
  clerkNotes: string;
  overrideReason?: string;
  auditTrail: AuditEvent[];
}
