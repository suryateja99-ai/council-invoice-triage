import type { ConfidenceLevel, ExtractedField, ExtractedInvoice, LineItem } from '../types/invoice';
import { parseFlexibleDateToIso } from './normalize';

export interface HeuristicParseOptions {
  isOcr?: boolean;
  ocrConfidence?: number; // 0-100 from tesseract
}

function field<T>(
  value: T,
  confidence: ConfidenceLevel,
  sourceNote?: string,
): ExtractedField<T> {
  return { value, confidence, sourceNote };
}

function parseMoneyToken(raw: string): number | null {
  const cleaned = raw
    .replace(/\b(?:AUD|USD|GBP|EUR|NZD|CAD|INR|RS\.?)\b/gi, '')
    .replace(/[$£€₹,\s]/g, '')
    .replace(/[()]/g, '')
    .replace(/\bCR\b/i, '')
    .trim();
  if (!cleaned || cleaned === '-') return null;
  const num = Number(cleaned);
  if (Number.isNaN(num)) return null;
  const isNeg = (raw.includes('(') && raw.includes(')')) || /\bCR\b/i.test(raw) || raw.trim().startsWith('-');
  return isNeg ? -Math.abs(num) : num;
}

function baseConfidence(opts: HeuristicParseOptions, matchedCleanly: boolean): ConfidenceLevel {
  if (!matchedCleanly) return 'low';
  if (opts.isOcr) {
    if ((opts.ocrConfidence ?? 0) >= 82) return 'medium';
    return 'low';
  }
  return 'high';
}

/**
 * Extracts a labeled field either from the same line (after colon/whitespace) OR
 * from the immediately following line when labels sit above values in grid layouts.
 */
function findSameOrNextLineValue(
  lines: string[],
  labelRegex: RegExp,
  valueRegex: RegExp,
): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(labelRegex);
    if (!m) continue;

    // 1. Check remainder of same line (and stop at wide 3-space column break if present)
    const afterLabel = line.slice((m.index ?? 0) + m[0].length).replace(/^[\s:#-]+/, '');
    const firstColumn = afterLabel.split(/\s{3,}/)[0].trim();
    const sameLineHit = firstColumn.match(valueRegex) ?? afterLabel.match(valueRegex);
    if (sameLineHit) {
      return (sameLineHit[1] ?? sameLineHit[0]).trim();
    }

    // 2. Check next line when label is standalone above value
    if (i + 1 < lines.length && afterLabel.length < 3) {
      const nextCol = lines[i + 1].split(/\s{3,}/)[0].trim();
      const nextHit = nextCol.match(valueRegex);
      if (nextHit) {
        return (nextHit[1] ?? nextHit[0]).trim();
      }
    }
  }
  return '';
}

function detectCurrency(rawText: string): { code: string; explicit: boolean } {
  const iso = rawText.match(/\b(AUD|USD|GBP|EUR|NZD|CAD|INR|SGD)\b/);
  if (iso) return { code: iso[1].toUpperCase(), explicit: true };
  if (/£/.test(rawText)) return { code: 'GBP', explicit: true };
  if (/€/.test(rawText)) return { code: 'EUR', explicit: true };
  if (/₹/.test(rawText)) return { code: 'INR', explicit: true };
  return { code: 'AUD', explicit: false };
}

export function parseInvoiceTextHeuristically(
  rawText: string,
  opts: HeuristicParseOptions = {},
): ExtractedInvoice {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const notes: string[] = [];
  if (opts.isOcr) {
    notes.push(
      `Extracted locally via browser OCR (mean confidence ${Math.round(opts.ocrConfidence ?? 0)}%). Verify scanned digits against the document viewer.`,
    );
  } else {
    notes.push('Extracted locally from native PDF text layer + deterministic rules.');
  }

  const isCreditNote = /\bcredit\s*note\b|\badjustment\s*note\b/i.test(rawText);
  const documentType = isCreditNote ? 'credit_note' : 'invoice';

  // Vendor Name: top header lines (split across 3-space column gaps), skipping Bill To / Council / Invoice banners
  let vendorName = '';
  let vendorConf: ConfidenceLevel = 'low';
  const headerSegments = lines
    .slice(0, 12)
    .flatMap((l) => l.split(/\s{3,}/))
    .map((s) => s.trim())
    .filter((s) => s.length > 2);

  const skipHeaderPattern =
    /^(tax\s*invoice|invoice(\s*(no|number|date|#))?|credit\s*note|page\s*\d+|bill\s*to|billed\s*to|ship\s*to|customer|to:|from:|date|abn|acn|vat|gst|ein|p\.?o\.?|city\s*council|riverbend|tel:|phone:|email:|www\.|http)/i;

  const corpSegment = headerSegments.find(
    (s) =>
      !skipHeaderPattern.test(s) &&
      !/\bcity\s*council\b/i.test(s) &&
      /\b(pty|ltd|limited|inc|llc|plc|corp|services|works|solutions|workshop|plumbing|parks|enterprises|group|trading)\b/i.test(
        s,
      ),
  );

  if (corpSegment) {
    vendorName = corpSegment
      .replace(/\b(?:TAX\s+)?(?:INVOICE|CREDIT\s+NOTE)\b.*$/i, '')
      .trim();
    vendorConf = baseConfidence(opts, true);
  } else {
    const firstUseful = headerSegments.find(
      (s) =>
        !skipHeaderPattern.test(s) &&
        !/\bcity\s*council\b/i.test(s) &&
        !/^\d+$/.test(s) &&
        !/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(s) &&
        s.length >= 4,
    );
    if (firstUseful) {
      vendorName = firstUseful
        .replace(/\b(?:TAX\s+)?(?:INVOICE|CREDIT\s+NOTE)\b.*$/i, '')
        .trim();
      vendorConf = 'medium';
    }
  }

  // Tax ID / ABN / GSTIN / VAT / EIN
  const vendorTaxId = findSameOrNextLineValue(
    lines,
    /\b(?:ABN|ACN|GSTIN|GST\s*(?:Reg|No\.?|#)|VAT\s*(?:No\.?|#)?|Tax\s*ID|EIN|TIN)\b/i,
    /^([A-Z0-9][A-Z0-9 \t-]{6,20}[A-Z0-9])/,
  );

  // Bank Account (BSB + Acc, Sort Code + Acc, IBAN, Account No)
  let vendorBankAccount = '';
  const bsbAccMatch = rawText.match(
    /(?:BSB|Sort[ \t]*Code|Routing)[ \t]*[:#]?[ \t]*(\d{2,3}(?:[-\s]?\d{2,4}){1,2})[ \t,;/|]*(?:Acc(?:ount)?|Acct)?[ \t]*(?:No\.?|Number|#)?[ \t]*[:#]?[ \t]*(\d[\d \t-]{4,14}\d)/i,
  );
  if (bsbAccMatch) {
    vendorBankAccount = `${bsbAccMatch[1].trim()} / ${bsbAccMatch[2].trim()}`;
  } else {
    vendorBankAccount = findSameOrNextLineValue(
      lines,
      /(?:Bank[ \t]*Account|Account[ \t]*(?:No\.?|Number|#)|IBAN|EFT[ \t]*Account)/i,
      /^([A-Z0-9][A-Z0-9 \t-]{5,26}[A-Z0-9])/,
    );
  }

  // Invoice Number (same-line OR next-line value)
  let invoiceNumber = findSameOrNextLineValue(
    lines,
    /(?:Tax[ \t]*Invoice[ \t]*(?:No\.?|Number|#)|Invoice[ \t]*(?:No\.?|Number|#)|Inv\.?[ \t]*(?:No\.?|#)|Bill[ \t]*(?:No\.?|#)|Document[ \t]*(?:No\.?|#))/i,
    /^([A-Z0-9][A-Z0-9\-_/]{1,26})/i,
  );
  if (/^(date|due|total|amount|number|no|invoice|tax|page)$/i.test(invoiceNumber)) {
    invoiceNumber = '';
  }

  // PO Number
  let purchaseOrderNumber = findSameOrNextLineValue(
    lines,
    /(?:Purchase[ \t]*Order|P\.?O\.?[ \t]*(?:No\.?|Number|#)|Customer[ \t]*Order|Order[ \t]*(?:No\.?|Number|#)|Ref(?:erence)?[ \t]*(?:No\.?|#))/i,
    /^([A-Z0-9][A-Z0-9\-_/]{1,22})/i,
  );
  if (/^(date|required|none|na|n\/a|pending|tbd)$/i.test(purchaseOrderNumber)) {
    purchaseOrderNumber = '';
  }

  // Dates (same-line OR next-line)
  const dateRegex =
    /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?[ \t-]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[ \t,-]+\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[ \t]+\d{1,2},?[ \t]+\d{4})/i;

  const invoiceDateRaw = findSameOrNextLineValue(
    lines,
    /(?:Invoice[ \t]*Date|Date[ \t]*of[ \t]*Issue|Issue[ \t]*Date|Inv\.?[ \t]*Date|Billing[ \t]*Date|Dated?)\b/i,
    dateRegex,
  ).replace(/(\d+)(?:st|nd|rd|th)\b/i, '$1');

  const dueDateRaw = findSameOrNextLineValue(
    lines,
    /(?:Due[ \t]*Date|Payment[ \t]*Due|Pay[ \t]*By|Due[ \t]*On)\b/i,
    dateRegex,
  ).replace(/(\d+)(?:st|nd|rd|th)\b/i, '$1');

  const invoiceDateIso = parseFlexibleDateToIso(invoiceDateRaw) ?? invoiceDateRaw;
  const dueDateIso = parseFlexibleDateToIso(dueDateRaw) ?? dueDateRaw;

  // Currency & Terms
  const curr = detectCurrency(rawText);
  const paymentTerms = findSameOrNextLineValue(
    lines,
    /(?:Payment[ \t]*Terms|Terms)\b/i,
    /^([A-Za-z0-9][A-Za-z0-9 \t-]{2,26})/,
  );

  // Totals (supports same-line AND next-line values; requires currency marker or decimal precision)
  const moneyTokenRegex =
    /(-?\(?(?:[$£€₹]\s*|(?:AUD|USD|GBP|EUR|NZD|CAD|INR)\s+)(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\)?(?:\s*CR)?|-?\(?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?(?:\s*CR)?)/i;

  const subRaw = findSameOrNextLineValue(
    lines,
    /(?:Sub[- \t]?total|Net[ \t]*Amount|Taxable[ \t]*(?:Amount|Value)|Total[ \t]*Excl\.?[ \t]*(?:GST|Tax|VAT)|Amount[ \t]*Before[ \t]*Tax)\b/i,
    moneyTokenRegex,
  );
  const taxLines = lines.filter(
    (l) => !/\b(?:VAT|GST|Tax)[ \t]*(?:No\.?|Number|ID|Reg|#)|\bGSTIN\b|\bTaxable\b/i.test(l),
  );
  const taxRaw = findSameOrNextLineValue(
    taxLines,
    /(?:Total[ \t]*Tax|Total[ \t]*GST|Total[ \t]*VAT|(?:Sales[ \t]*)?(?:GST|VAT|Tax)\b(?:[ \t]*\(?\d+(?:\.\d+)?%?\)?)?)/i,
    moneyTokenRegex,
  );

  // Total: scan all total-like lines and take the last valid payable total
  let totalRaw = '';
  const totalLabelRegex =
    /(?:Total[ \t]*(?:Due|Payable|Amount|Incl\.?[ \t]*(?:GST|Tax|VAT)|Invoice)?|Amount[ \t]*(?:Due|Payable)|Balance[ \t]*Due|Grand[ \t]*Total|Invoice[ \t]*Total)\b/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/sub[- \t]?total|excl\.?\s*(gst|tax|vat)|before\s*tax/i.test(line)) continue;
    const m = line.match(totalLabelRegex);
    if (!m) continue;
    const afterLabel = line.slice((m.index ?? 0) + m[0].length);
    const sameHit = afterLabel.match(moneyTokenRegex);
    if (sameHit) {
      totalRaw = sameHit[1];
    } else if (i + 1 < lines.length && afterLabel.replace(/[:\s()A-Z]/g, '').length === 0) {
      const nextHit = lines[i + 1].match(moneyTokenRegex);
      if (nextHit) totalRaw = nextHit[1];
    }
  }

  const subtotal = subRaw ? parseMoneyToken(subRaw) : null;
  const taxAmount = taxRaw ? parseMoneyToken(taxRaw) : null;
  const totalAmount = totalRaw ? parseMoneyToken(totalRaw) : null;

  // Line items: detect table rows across common formats
  const lineItems: LineItem[] = [];
  let inTable = false;
  let pendingDesc = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/\b(description|particulars|item|service)\b/i.test(line) && /\b(qty|quantity|rate|price|amount|total)\b/i.test(line)) {
      inTable = true;
      pendingDesc = '';
      continue;
    }

    if (/^(?:sub[- \t]?total|gst|vat|tax\b|total|amount\s*due|balance|remittance|bank|bsb|sort\s*code|iban|account|abn|acn|ein|tin|invoice|inv\b|date|due|p\.?o\.?|purchase\s*order|bill\s*to|notes|terms)/i.test(line)) {
      inTable = false;
      pendingDesc = '';
      continue;
    }

    // Format 1: "<desc> <qty> <unitPrice> [tax%] <lineTotal>" (requires currency marker or decimal precision on prices)
    const fullRow = line.match(
      /^(.{3,95}?)\s+(\d+(?:\.\d+)?)\s+(?:[$£€₹]\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})\s+(?:\d{1,2}%\s+)?(?:[$£€₹]\s*)?(-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})$/,
    );
    if (fullRow) {
      const desc = (pendingDesc ? `${pendingDesc} ${fullRow[1]}` : fullRow[1]).trim();
      pendingDesc = '';
      lineItems.push({
        id: `li-${lineItems.length + 1}`,
        description: desc,
        quantity: Number(fullRow[2]),
        unitPrice: parseMoneyToken(fullRow[3]),
        taxRate: 10,
        lineTotal: parseMoneyToken(fullRow[4]),
        confidence: opts.isOcr ? 'medium' : 'high',
      });
      continue;
    }

    // Format 2: Inside an explicit table section, "<desc> <lineTotal>" (e.g. lump sum line item)
    if (inTable) {
      const lumpRow = line.match(
        /^([A-Za-z].{3,90}?)\s{2,}(?:[$£€₹]\s*)?(-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})$/,
      );
      if (lumpRow) {
        const desc = (pendingDesc ? `${pendingDesc} ${lumpRow[1]}` : lumpRow[1]).trim();
        pendingDesc = '';
        lineItems.push({
          id: `li-${lineItems.length + 1}`,
          description: desc,
          quantity: 1,
          unitPrice: parseMoneyToken(lumpRow[2]),
          taxRate: 10,
          lineTotal: parseMoneyToken(lumpRow[2]),
          confidence: opts.isOcr ? 'medium' : 'medium',
        });
        continue;
      }

      // Multi-line description wrapping before numeric line
      if (!/\d+\.\d{2}/.test(line) && line.length >= 4 && line.length <= 80) {
        pendingDesc = pendingDesc ? `${pendingDesc} ${line}` : line;
      }
    }
  }

  return {
    documentType,
    vendorName: field(
      vendorName,
      vendorName ? vendorConf : 'low',
      vendorName ? undefined : 'Vendor header not clearly detected',
    ),
    vendorTaxId: field(vendorTaxId, baseConfidence(opts, Boolean(vendorTaxId))),
    vendorBankAccount: field(vendorBankAccount, baseConfidence(opts, Boolean(vendorBankAccount))),
    invoiceNumber: field(
      invoiceNumber,
      baseConfidence(opts, Boolean(invoiceNumber)),
      invoiceNumber ? undefined : 'Invoice number not matched',
    ),
    purchaseOrderNumber: field(
      purchaseOrderNumber,
      purchaseOrderNumber ? baseConfidence(opts, true) : 'medium',
      purchaseOrderNumber ? undefined : 'No PO reference found on document',
    ),
    invoiceDate: field(
      invoiceDateIso,
      baseConfidence(opts, Boolean(parseFlexibleDateToIso(invoiceDateIso))),
      invoiceDateIso ? undefined : 'Invoice date missing or unclear',
    ),
    dueDate: field(
      dueDateIso,
      dueDateIso ? baseConfidence(opts, Boolean(parseFlexibleDateToIso(dueDateIso))) : 'medium',
    ),
    currency: field(curr.code, curr.explicit ? 'high' : 'medium', curr.explicit ? undefined : 'Defaulted to AUD'),
    paymentTerms: field(paymentTerms, paymentTerms ? 'medium' : 'low'),
    subtotal: field(subtotal, baseConfidence(opts, subtotal !== null)),
    taxAmount: field(taxAmount, baseConfidence(opts, taxAmount !== null)),
    totalAmount: field(
      totalAmount,
      baseConfidence(opts, totalAmount !== null),
      totalAmount !== null ? undefined : 'Total payable amount missing',
    ),
    lineItems,
    extractionNotes: notes,
  };
}
