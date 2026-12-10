import type {
  DuplicateComparisonRecord,
  DuplicateComparisonReport,
  DuplicateMatch,
  ExtractedInvoice,
  LedgerEntry,
  PolicySettings,
} from '../types/invoice';
import {
  daysBetweenIso,
  formatMoney,
  homoglyphNormalizeInvoiceNumber,
  normalizeInvoiceNumber,
  normalizeTaxId,
  normalizeVendorName,
  parseFlexibleDateToIso,
} from './normalize';

export interface DuplicateCompareInput {
  invoice: ExtractedInvoice;
  fileSha256?: string;
  ledger: LedgerEntry[];
  policy: PolicySettings;
  referenceDateIso?: string;
}

function vendorsMatch(
  extractedVendor: string,
  extractedTaxId: string,
  ledgerVendor: string,
  ledgerTaxId?: string,
): boolean {
  const normTaxA = normalizeTaxId(extractedTaxId);
  const normTaxB = normalizeTaxId(ledgerTaxId ?? '');
  if (normTaxA.length >= 6 && normTaxB.length >= 6 && normTaxA === normTaxB) {
    return true;
  }
  const normA = normalizeVendorName(extractedVendor);
  const normB = normalizeVendorName(ledgerVendor);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.includes(normB) || normB.includes(normA)) {
    return Math.min(normA.length, normB.length) >= 5;
  }
  return false;
}

/**
 * Synchronous deterministic comparison of the uploaded extracted JSON against
 * stored invoices within `policy.duplicateLookbackDays` (default 5 days).
 */
export function runDuplicateComparison(input: DuplicateCompareInput): DuplicateComparisonReport {
  const { invoice, fileSha256, ledger, policy } = input;
  const todayIso = input.referenceDateIso ?? new Date().toISOString().slice(0, 10);
  const lookbackDays = Math.max(0, policy.duplicateLookbackDays ?? 5);

  const normInv = normalizeInvoiceNumber(invoice.invoiceNumber.value);
  const homoInv = homoglyphNormalizeInvoiceNumber(invoice.invoiceNumber.value);
  const invDateIso = parseFlexibleDateToIso(invoice.invoiceDate.value);
  const totalVal = invoice.totalAmount.value;

  const matches: DuplicateMatch[] = [];
  const comparedRecords: DuplicateComparisonRecord[] = [];

  for (const entry of ledger) {
    if (entry.status === 'rejected') continue;

    // Filter to lookback window when duplicateLookbackDays > 0
    const entryRefDate =
      parseFlexibleDateToIso(entry.invoiceDate) ??
      parseFlexibleDateToIso(entry.processedAt.slice(0, 10));
    if (lookbackDays > 0 && entryRefDate) {
      const age = Math.abs(daysBetweenIso(entryRefDate, todayIso));
      if (age > lookbackDays) {
        continue;
      }
    }

    // 1. Exact SHA-256 file duplicate
    if (fileSha256 && entry.fileSha256 && fileSha256 === entry.fileSha256) {
      const explanation = `Exact same document file (SHA-256) was already ${entry.status.replace(/_/g, ' ')} on ${entry.processedAt.slice(0, 10)}.`;
      matches.push({
        ledgerEntryId: entry.id,
        matchType: 'file_hash',
        confidence: 'certain',
        matchedVendor: entry.vendorName,
        matchedInvoiceNumber: entry.invoiceNumber,
        matchedDate: entry.invoiceDate,
        matchedTotal: entry.totalAmount,
        matchedStatus: entry.status,
        explanation,
      });
      comparedRecords.push({
        ledgerEntryId: entry.id,
        vendorName: entry.vendorName,
        invoiceNumber: entry.invoiceNumber,
        invoiceDate: entry.invoiceDate,
        totalAmount: entry.totalAmount,
        matched: true,
        reason: 'SHA-256 file match',
      });
      continue;
    }

    const sameVendor = vendorsMatch(
      invoice.vendorName.value,
      invoice.vendorTaxId.value,
      entry.vendorName,
      entry.vendorTaxId,
    );
    const entryNormInv = normalizeInvoiceNumber(entry.invoiceNumber);
    const entryHomoInv = homoglyphNormalizeInvoiceNumber(entry.invoiceNumber);

    // 2. Exact vendor + normalized invoice number
    if (sameVendor && normInv && entryNormInv && normInv === entryNormInv) {
      const explanation = `Invoice ${entry.invoiceNumber} from ${entry.vendorName} (${formatMoney(entry.totalAmount, entry.currency)}) is already ${entry.status.replace(/_/g, ' ')} (dated ${entry.invoiceDate}).`;
      matches.push({
        ledgerEntryId: entry.id,
        matchType: 'exact_invoice',
        confidence: 'certain',
        matchedVendor: entry.vendorName,
        matchedInvoiceNumber: entry.invoiceNumber,
        matchedDate: entry.invoiceDate,
        matchedTotal: entry.totalAmount,
        matchedStatus: entry.status,
        explanation,
      });
      comparedRecords.push({
        ledgerEntryId: entry.id,
        vendorName: entry.vendorName,
        invoiceNumber: entry.invoiceNumber,
        invoiceDate: entry.invoiceDate,
        totalAmount: entry.totalAmount,
        matched: true,
        reason: 'Exact vendor + invoice # match',
      });
      continue;
    }

    // 3. OCR homoglyph near-duplicate invoice number
    if (sameVendor && homoInv && entryHomoInv && homoInv === entryHomoInv) {
      const explanation = `Possible OCR lookalike duplicate: "${invoice.invoiceNumber.value}" matches "${entry.invoiceNumber}" from ${entry.vendorName} after normalizing B/8, O/0, and I/1.`;
      matches.push({
        ledgerEntryId: entry.id,
        matchType: 'near_invoice_number',
        confidence: 'likely',
        matchedVendor: entry.vendorName,
        matchedInvoiceNumber: entry.invoiceNumber,
        matchedDate: entry.invoiceDate,
        matchedTotal: entry.totalAmount,
        matchedStatus: entry.status,
        explanation,
      });
      comparedRecords.push({
        ledgerEntryId: entry.id,
        vendorName: entry.vendorName,
        invoiceNumber: entry.invoiceNumber,
        invoiceDate: entry.invoiceDate,
        totalAmount: entry.totalAmount,
        matched: true,
        reason: 'OCR lookalike invoice # match',
      });
      continue;
    }

    // 4. Same vendor + exact total within window
    const entryDateIso = parseFlexibleDateToIso(entry.invoiceDate);
    if (
      sameVendor &&
      totalVal !== null &&
      Math.abs(totalVal - entry.totalAmount) <= policy.roundingTolerance &&
      invDateIso &&
      entryDateIso &&
      Math.abs(daysBetweenIso(invDateIso, entryDateIso)) <= policy.nearDuplicateDateWindowDays
    ) {
      const explanation = `Same vendor (${entry.vendorName}) and exact amount (${formatMoney(entry.totalAmount, entry.currency)}) within ${policy.nearDuplicateDateWindowDays} days of ${entry.invoiceNumber} (${entry.invoiceDate}).`;
      matches.push({
        ledgerEntryId: entry.id,
        matchType: 'same_vendor_amount_date',
        confidence: 'likely',
        matchedVendor: entry.vendorName,
        matchedInvoiceNumber: entry.invoiceNumber,
        matchedDate: entry.invoiceDate,
        matchedTotal: entry.totalAmount,
        matchedStatus: entry.status,
        explanation,
      });
      comparedRecords.push({
        ledgerEntryId: entry.id,
        vendorName: entry.vendorName,
        invoiceNumber: entry.invoiceNumber,
        invoiceDate: entry.invoiceDate,
        totalAmount: entry.totalAmount,
        matched: true,
        reason: 'Same vendor + amount within date window',
      });
      continue;
    }

    comparedRecords.push({
      ledgerEntryId: entry.id,
      vendorName: entry.vendorName,
      invoiceNumber: entry.invoiceNumber,
      invoiceDate: entry.invoiceDate,
      totalAmount: entry.totalAmount,
      matched: false,
      reason: 'No collision',
    });
  }

  return {
    comparedAt: new Date().toISOString(),
    endpoint: policy.duplicateApiEndpoint.trim() || 'Built-in JSON Duplicate Comparison API',
    lookbackDays,
    invoicesScannedCount: comparedRecords.length,
    uploadedSnapshot: {
      vendorName: invoice.vendorName.value,
      invoiceNumber: invoice.invoiceNumber.value,
      invoiceDate: invoice.invoiceDate.value,
      totalAmount: invoice.totalAmount.value,
      fileSha256: fileSha256 ?? '',
    },
    matches,
    comparedRecords,
  };
}

/**
 * Invokes an external Duplicate Comparison API endpoint if configured in Settings,
 * sending the uploaded extracted JSON and stored invoices, and falling back cleanly
 * to the deterministic local JSON comparison engine.
 */
export async function callDuplicateComparisonApi(
  input: DuplicateCompareInput,
): Promise<DuplicateComparisonReport> {
  const localReport = runDuplicateComparison(input);
  const endpoint = input.policy.duplicateApiEndpoint.trim();
  if (!endpoint) {
    return localReport;
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uploadedInvoice: localReport.uploadedSnapshot,
        extractedJson: input.invoice,
        lookbackDays: localReport.lookbackDays,
        storedInvoices: input.ledger,
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const remote = (await res.json()) as Partial<DuplicateComparisonReport>;
    return {
      ...localReport,
      endpoint,
      matches: Array.isArray(remote.matches) ? remote.matches : localReport.matches,
      comparedRecords: Array.isArray(remote.comparedRecords)
        ? remote.comparedRecords
        : localReport.comparedRecords,
    };
  } catch {
    return {
      ...localReport,
      endpoint: `${endpoint} (unreachable — used local JSON comparison)`,
    };
  }
}
