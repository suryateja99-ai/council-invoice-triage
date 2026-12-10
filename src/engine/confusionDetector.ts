import type { DocumentBBox, ExtractedInvoice, FieldConfusion } from '../types/invoice';

export interface WordCoordinate {
  text: string;
  page: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  confidence: number; // 0-100
}

const CONFUSION_PAIRS: Array<{
  char: string;
  alt: string;
  label: string;
}> = [
  { char: 'B', alt: '8', label: '"B" or "8"' },
  { char: '8', alt: 'B', label: '"8" or "B"' },
  { char: 'O', alt: '0', label: '"O" or "0"' },
  { char: '0', alt: 'O', label: '"0" or "O"' },
  { char: 'I', alt: '1', label: '"I" or "1"' },
  { char: '1', alt: 'I', label: '"1" or "I"' },
  { char: 'S', alt: '5', label: '"S" or "5"' },
];

function findWordBBox(
  value: string,
  words: WordCoordinate[],
): { bbox?: DocumentBBox; wordConfidence?: number } {
  if (!value || words.length === 0) return {};
  const cleanTarget = value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (!cleanTarget) return {};

  // Try exact or substring match on a word
  for (const w of words) {
    const cleanWord = w.text.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!cleanWord) continue;
    if (
      cleanWord === cleanTarget ||
      (cleanTarget.length >= 4 && (cleanWord.includes(cleanTarget) || cleanTarget.includes(cleanWord)))
    ) {
      return {
        bbox: {
          page: w.page,
          xPct: Math.max(0, w.xPct - 1.2),
          yPct: Math.max(0, w.yPct - 0.8),
          wPct: Math.min(100, w.wPct + 2.4),
          hPct: Math.min(100, w.hPct + 1.6),
        },
        wordConfidence: w.confidence,
      };
    }
  }

  // Fallback: match the last significant token (e.g. "1320.00" or "B042")
  const tokens = value
    .split(/[\s/,-]+/)
    .map((t) => t.replace(/[^A-Z0-9.]/gi, '').toUpperCase())
    .filter((t) => t.length >= 3);
  for (const token of tokens.reverse()) {
    const hit = words.find((w) => w.text.toUpperCase().includes(token));
    if (hit) {
      return {
        bbox: {
          page: hit.page,
          xPct: Math.max(0, hit.xPct - 1.2),
          yPct: Math.max(0, hit.yPct - 0.8),
          wPct: Math.min(100, hit.wPct + 2.4),
          hPct: Math.min(100, hit.hPct + 1.6),
        },
        wordConfidence: hit.confidence,
      };
    }
  }

  return {};
}

function buildCharConfusion(
  fieldKey: string,
  fieldLabel: string,
  value: string,
  words: WordCoordinate[],
  isOcr: boolean,
): FieldConfusion | undefined {
  if (!value) return undefined;
  const { bbox, wordConfidence } = findWordBBox(value, words);

  // Check if OCR/scan produced lookalike ambiguity in alphanumeric codes (invoice #, PO #, bank)
  const needsLookalikeCheck =
    isOcr || (wordConfidence !== undefined && wordConfidence < 88);

  if (needsLookalikeCheck) {
    // Prefer B/8 or O/0 inside alphanumeric codes
    for (const pair of CONFUSION_PAIRS) {
      const idx = value.indexOf(pair.char);
      if (idx !== -1) {
        // Avoid flagging obvious pure words when checking B/8 in invoice/bank numbers
        const altValue = `${value.slice(0, idx)}${pair.alt}${value.slice(idx + 1)}`;
        return {
          fieldKey,
          fieldLabel,
          snippet: value,
          question: `Confirm ${fieldLabel}: is "${pair.char}" in "${value}" actually ${pair.label}?`,
          alternatives: [value, altValue],
          bbox,
          resolved: false,
        };
      }
    }
  }

  if (wordConfidence !== undefined && wordConfidence < 82) {
    return {
      fieldKey,
      fieldLabel,
      snippet: value,
      question: `Low scan clarity (${Math.round(wordConfidence)}%) on ${fieldLabel}: confirm "${value}"`,
      alternatives: [value],
      bbox,
      resolved: false,
    };
  }

  return undefined;
}

/**
 * Enriches extracted fields with exact document bounding boxes and character-level
 * confirmation questions (e.g. "Is this 'B' or '8'?") so clerks see pinned callouts
 * right over confused regions of the scanned invoice.
 */
export function attachFieldConfusions(
  invoice: ExtractedInvoice,
  words: WordCoordinate[],
  isOcr: boolean,
): ExtractedInvoice {
  const next: ExtractedInvoice = {
    ...invoice,
    vendorName: { ...invoice.vendorName },
    vendorTaxId: { ...invoice.vendorTaxId },
    vendorBankAccount: { ...invoice.vendorBankAccount },
    invoiceNumber: { ...invoice.invoiceNumber },
    purchaseOrderNumber: { ...invoice.purchaseOrderNumber },
    invoiceDate: { ...invoice.invoiceDate },
    dueDate: { ...invoice.dueDate },
    currency: { ...invoice.currency },
    paymentTerms: { ...invoice.paymentTerms },
    subtotal: { ...invoice.subtotal },
    taxAmount: { ...invoice.taxAmount },
    totalAmount: { ...invoice.totalAmount },
  };

  // Invoice Number confusion (highest priority for duplicate prevention)
  if (!next.invoiceNumber.confusion && next.invoiceNumber.value) {
    const conf = buildCharConfusion(
      'invoiceNumber',
      'Invoice Number',
      next.invoiceNumber.value,
      words,
      isOcr || next.invoiceNumber.confidence !== 'high',
    );
    if (conf) {
      next.invoiceNumber.confusion = conf;
      if (next.invoiceNumber.confidence === 'high') next.invoiceNumber.confidence = 'medium';
    }
  }

  // Bank account / BSB confusion
  if (!next.vendorBankAccount.confusion && next.vendorBankAccount.value) {
    const { bbox, wordConfidence } = findWordBBox(next.vendorBankAccount.value, words);
    if (
      (isOcr || next.vendorBankAccount.confidence !== 'high') &&
      wordConfidence !== undefined &&
      wordConfidence < 85
    ) {
      next.vendorBankAccount.confusion = {
        fieldKey: 'vendorBankAccount',
        fieldLabel: 'Bank Account / BSB',
        snippet: next.vendorBankAccount.value,
        question: `Confirm bank digits on scan (${Math.round(wordConfidence)}% OCR confidence): "${next.vendorBankAccount.value}"`,
        alternatives: [next.vendorBankAccount.value],
        bbox,
        resolved: false,
      };
    }
  }

  // Total Amount confusion
  if (!next.totalAmount.confusion && next.totalAmount.value !== null) {
    const totalStr = next.totalAmount.value.toFixed(2);
    const { bbox, wordConfidence } = findWordBBox(totalStr, words);
    if (next.totalAmount.confidence !== 'high' || (wordConfidence !== undefined && wordConfidence < 84)) {
      next.totalAmount.confusion = {
        fieldKey: 'totalAmount',
        fieldLabel: 'Total Payable',
        snippet: `$${totalStr}`,
        question: `Confirm scanned Total Payable amount: is this $${totalStr}?`,
        alternatives: [totalStr],
        bbox,
        resolved: false,
      };
    }
  }

  // Missing PO spotlight (points near top-right header if no PO bbox found)
  if (!next.purchaseOrderNumber.value.trim() && !next.purchaseOrderNumber.confusion) {
    const invBox = findWordBBox(next.invoiceNumber.value, words).bbox;
    next.purchaseOrderNumber.confusion = {
      fieldKey: 'purchaseOrderNumber',
      fieldLabel: 'Purchase Order (PO)',
      snippet: 'Missing PO',
      question: 'No Purchase Order number detected in invoice header — verify if a PO is printed or non-PO work.',
      alternatives: [],
      bbox: invBox
        ? { page: invBox.page, xPct: Math.max(0, invBox.xPct - 2), yPct: Math.min(85, invBox.yPct + 7), wPct: 26, hPct: 5 }
        : { page: 1, xPct: 52, yPct: 18, wPct: 34, hPct: 10 },
      resolved: false,
    };
  }

  // Attach bbox if AI returned a confusion without coordinates
  const keys = [
    'vendorName',
    'vendorTaxId',
    'vendorBankAccount',
    'invoiceNumber',
    'purchaseOrderNumber',
    'invoiceDate',
    'dueDate',
  ] as const;
  for (const k of keys) {
    const f = next[k];
    if (f.confusion && !f.confusion.bbox && f.value) {
      const { bbox } = findWordBBox(f.value, words);
      if (bbox) f.confusion.bbox = bbox;
    }
  }

  return next;
}

export function getActiveConfusions(invoice: ExtractedInvoice): FieldConfusion[] {
  const fields = [
    invoice.invoiceNumber,
    invoice.totalAmount,
    invoice.vendorBankAccount,
    invoice.purchaseOrderNumber,
    invoice.invoiceDate,
    invoice.dueDate,
    invoice.vendorName,
    invoice.vendorTaxId,
    invoice.subtotal,
    invoice.taxAmount,
  ];
  return fields
    .map((f) => f.confusion)
    .filter((c): c is FieldConfusion => Boolean(c && !c.resolved));
}
