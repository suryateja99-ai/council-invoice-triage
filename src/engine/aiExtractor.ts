import { GEMINI_API_KEY } from '../data/councilSeed';
import type {
  ConfidenceLevel,
  DocumentBBox,
  ExtractedField,
  ExtractedInvoice,
  FieldConfusion,
  LineItem,
  PolicySettings,
} from '../types/invoice';

interface RawConfusion {
  snippet?: string;
  question?: string;
  alternatives?: string[];
  bbox?: {
    page?: number;
    xPct?: number;
    yPct?: number;
    wPct?: number;
    hPct?: number;
  };
}

interface RawAiField<T> {
  value?: T;
  confidence?: ConfidenceLevel;
  sourceNote?: string;
  confusion?: RawConfusion;
}

interface RawAiInvoice {
  documentType?: 'invoice' | 'credit_note' | 'unknown';
  vendorName?: RawAiField<string>;
  vendorTaxId?: RawAiField<string>;
  vendorBankAccount?: RawAiField<string>;
  invoiceNumber?: RawAiField<string>;
  purchaseOrderNumber?: RawAiField<string>;
  invoiceDate?: RawAiField<string>;
  dueDate?: RawAiField<string>;
  currency?: RawAiField<string>;
  paymentTerms?: RawAiField<string>;
  subtotal?: RawAiField<number | null>;
  taxAmount?: RawAiField<number | null>;
  totalAmount?: RawAiField<number | null>;
  lineItems?: Array<{
    description?: string;
    quantity?: number | null;
    unitPrice?: number | null;
    taxRate?: number | null;
    lineTotal?: number | null;
    confidence?: ConfidenceLevel;
  }>;
  extractionNotes?: string[];
}

const INVOICE_EXTRACTION_PROMPT = `You are a high-precision invoice data extraction assistant for a City Council Accounts Payable team.
Read EVERY page of this supplier invoice PDF or scanned image carefully and extract all available structured fields, adapting to any invoice layout, column order, or currency.

CRITICAL EXTRACTION RULES:
1. vendorName MUST be the SUPPLIER / ISSUER (who sent the bill and is being paid), NEVER the "Bill To" / customer (e.g. City Council).
2. Extract EVERY visible field that is present on the document:
   - vendorTaxId: ABN, ACN, VAT, GSTIN, EIN, or Tax ID
   - vendorBankAccount: BSB + Account Number, Sort Code + Account, IBAN, or bank remittance details
   - invoiceNumber: Invoice No / Tax Invoice # / Bill No / Reference
   - purchaseOrderNumber: PO Number / Purchase Order / Customer Order Ref (empty string if none printed)
   - invoiceDate and dueDate: normalize to YYYY-MM-DD when unambiguous; keep printed string and lower confidence if unclear
   - currency: 3-letter ISO code (AUD, USD, GBP, EUR, NZD, INR, etc.) inferred from symbols/text
   - paymentTerms: e.g. Net 30, 14 Days, Due on Receipt
   - lineItems: extract ALL line items from the invoice table (description, quantity, unitPrice, taxRate, lineTotal)
   - subtotal, taxAmount, totalAmount: extract the EXACT printed numbers (even if they don't add up—NEVER silently fix supplier math errors!)
3. Rate confidence honestly as "high", "medium", or "low" based on clarity.
4. ONLY when a character/digit is genuinely blurry or ambiguous (e.g. "B" vs "8", "O" vs "0", "I" vs "1", "S" vs "5"), populate "confusion" with snippet, question, alternatives, and approximate page bbox { page, xPct, yPct, wPct, hPct }. Otherwise leave confusion null.
5. Return ONLY valid JSON matching the schema.`;

const CONFUSION_SCHEMA = {
  type: 'OBJECT',
  nullable: true,
  properties: {
    snippet: { type: 'STRING' },
    question: { type: 'STRING' },
    alternatives: { type: 'ARRAY', items: { type: 'STRING' } },
    bbox: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        page: { type: 'NUMBER' },
        xPct: { type: 'NUMBER' },
        yPct: { type: 'NUMBER' },
        wPct: { type: 'NUMBER' },
        hPct: { type: 'NUMBER' },
      },
    },
  },
};

function makeStringFieldSchema() {
  return {
    type: 'OBJECT',
    properties: {
      value: { type: 'STRING' },
      confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
      sourceNote: { type: 'STRING' },
      confusion: CONFUSION_SCHEMA,
    },
    required: ['value', 'confidence'],
  };
}

function makeNumberFieldSchema() {
  return {
    type: 'OBJECT',
    properties: {
      value: { type: 'NUMBER', nullable: true },
      confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
      sourceNote: { type: 'STRING' },
      confusion: CONFUSION_SCHEMA,
    },
    required: ['confidence'],
  };
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    documentType: { type: 'STRING', enum: ['invoice', 'credit_note', 'unknown'] },
    vendorName: makeStringFieldSchema(),
    vendorTaxId: makeStringFieldSchema(),
    vendorBankAccount: makeStringFieldSchema(),
    invoiceNumber: makeStringFieldSchema(),
    purchaseOrderNumber: makeStringFieldSchema(),
    invoiceDate: makeStringFieldSchema(),
    dueDate: makeStringFieldSchema(),
    currency: makeStringFieldSchema(),
    paymentTerms: makeStringFieldSchema(),
    subtotal: makeNumberFieldSchema(),
    taxAmount: makeNumberFieldSchema(),
    totalAmount: makeNumberFieldSchema(),
    lineItems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          description: { type: 'STRING' },
          quantity: { type: 'NUMBER', nullable: true },
          unitPrice: { type: 'NUMBER', nullable: true },
          taxRate: { type: 'NUMBER', nullable: true },
          lineTotal: { type: 'NUMBER', nullable: true },
          confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
        },
        required: ['description', 'confidence'],
      },
    },
    extractionNotes: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: [
    'documentType',
    'vendorName',
    'invoiceNumber',
    'invoiceDate',
    'totalAmount',
    'lineItems',
  ],
};

function sanitizeConf(c: unknown): ConfidenceLevel {
  if (c === 'high' || c === 'medium' || c === 'low') return c;
  const num = typeof c === 'number' ? c : typeof c === 'string' ? Number(c) : NaN;
  if (!Number.isNaN(num)) {
    const norm = num > 1 ? num / 100 : num;
    if (norm >= 0.85) return 'high';
    if (norm >= 0.6) return 'medium';
    return 'low';
  }
  return 'medium';
}

function coerceNumber(v: unknown): number | null {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[$,\s]/g, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

function toBBox(raw?: RawConfusion['bbox']): DocumentBBox | undefined {
  if (
    !raw ||
    typeof raw.xPct !== 'number' ||
    typeof raw.yPct !== 'number' ||
    typeof raw.wPct !== 'number' ||
    typeof raw.hPct !== 'number'
  ) {
    return undefined;
  }
  return {
    page: typeof raw.page === 'number' && raw.page >= 1 ? Math.round(raw.page) : 1,
    xPct: Math.max(0, Math.min(95, raw.xPct)),
    yPct: Math.max(0, Math.min(95, raw.yPct)),
    wPct: Math.max(4, Math.min(90, raw.wPct)),
    hPct: Math.max(2.5, Math.min(50, raw.hPct)),
  };
}

function toConfusion(
  fieldKey: string,
  fieldLabel: string,
  raw?: RawConfusion,
): FieldConfusion | undefined {
  if (!raw || !raw.question) return undefined;
  return {
    fieldKey,
    fieldLabel,
    snippet: raw.snippet ?? '',
    question: raw.question,
    alternatives: Array.isArray(raw.alternatives) ? raw.alternatives : [],
    bbox: toBBox(raw.bbox),
    resolved: false,
  };
}

function toStringField(
  fieldKey: string,
  fieldLabel: string,
  raw?: RawAiField<string>,
): ExtractedField<string> {
  return {
    value: typeof raw?.value === 'string' ? raw.value.trim() : '',
    confidence: sanitizeConf(raw?.confidence),
    sourceNote: raw?.sourceNote,
    confusion: toConfusion(fieldKey, fieldLabel, raw?.confusion),
  };
}

function toNumberField(
  fieldKey: string,
  fieldLabel: string,
  raw?: RawAiField<number | null>,
): ExtractedField<number | null> {
  const num = coerceNumber(raw?.value);
  return {
    value: num,
    confidence: sanitizeConf(raw?.confidence),
    sourceNote: raw?.sourceNote,
    confusion: toConfusion(fieldKey, fieldLabel, raw?.confusion),
  };
}

function normalizeRawAiInvoice(raw: RawAiInvoice): ExtractedInvoice {
  const lineItems: LineItem[] = (raw.lineItems ?? []).map((item, idx) => ({
    id: `li-${idx + 1}`,
    description: item.description?.trim() || `Line item ${idx + 1}`,
    quantity: coerceNumber(item.quantity),
    unitPrice: coerceNumber(item.unitPrice),
    taxRate: coerceNumber(item.taxRate),
    lineTotal: coerceNumber(item.lineTotal),
    confidence: sanitizeConf(item.confidence),
  }));

  return {
    documentType:
      raw.documentType === 'credit_note' || raw.documentType === 'invoice'
        ? raw.documentType
        : 'unknown',
    vendorName: toStringField('vendorName', 'Supplier / Vendor Name', raw.vendorName),
    vendorTaxId: toStringField('vendorTaxId', 'Vendor ABN / Tax ID', raw.vendorTaxId),
    vendorBankAccount: toStringField('vendorBankAccount', 'Bank Account / BSB', raw.vendorBankAccount),
    invoiceNumber: toStringField('invoiceNumber', 'Invoice Number', raw.invoiceNumber),
    purchaseOrderNumber: toStringField('purchaseOrderNumber', 'Purchase Order (PO)', raw.purchaseOrderNumber),
    invoiceDate: toStringField('invoiceDate', 'Invoice Date', raw.invoiceDate),
    dueDate: toStringField('dueDate', 'Due Date', raw.dueDate),
    currency: toStringField(
      'currency',
      'Currency',
      raw.currency?.value ? raw.currency : { value: 'AUD', confidence: 'medium' },
    ),
    paymentTerms: toStringField('paymentTerms', 'Payment Terms', raw.paymentTerms),
    subtotal: toNumberField('subtotal', 'Subtotal', raw.subtotal),
    taxAmount: toNumberField('taxAmount', 'Tax / GST', raw.taxAmount),
    totalAmount: toNumberField('totalAmount', 'Total Payable', raw.totalAmount),
    lineItems,
    extractionNotes: Array.isArray(raw.extractionNotes) ? raw.extractionNotes : [],
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-3.8-flash',
];

export interface GeminiExtractionResult {
  invoice: ExtractedInvoice;
  usedModel: string;
}

export async function extractWithGemini(
  fileBuffer: ArrayBuffer,
  mimeType: string,
  pageDataUrls: string[],
  policy: PolicySettings,
): Promise<GeminiExtractionResult> {
  if (!GEMINI_API_KEY.trim()) {
    throw new Error('Gemini API key is not configured.');
  }

  const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
  const parts: Array<Record<string, unknown>> = [{ text: INVOICE_EXTRACTION_PROMPT }];

  if (
    (normalizedMime === 'application/pdf' || normalizedMime.startsWith('image/')) &&
    fileBuffer.byteLength <= 15 * 1024 * 1024
  ) {
    parts.push({
      inlineData: {
        mimeType: normalizedMime,
        data: arrayBufferToBase64(fileBuffer),
      },
    });
  } else if (pageDataUrls.length > 0) {
    for (const dataUrl of pageDataUrls.slice(0, 5)) {
      const [meta, b64] = dataUrl.split(',');
      const imgMime = meta.match(/data:(.*?);base64/)?.[1] ?? 'image/png';
      parts.push({ inlineData: { mimeType: imgMime, data: b64 } });
    }
  }

  const preferred = policy.geminiModel || 'gemini-3.5-flash';
  const modelChain = [preferred, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== preferred)];
  const errors: string[] = [];

  for (const model of modelChain) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY.trim())}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      errors.push(`${model} (${res.status}): ${errText.slice(0, 140)}`);
      continue;
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const jsonText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!jsonText) {
      errors.push(`${model}: empty response`);
      continue;
    }

    const parsed = JSON.parse(jsonText) as RawAiInvoice;
    return {
      invoice: normalizeRawAiInvoice(parsed),
      usedModel: model,
    };
  }

  throw new Error(`All Gemini models failed: ${errors.join(' | ')}`);
}
