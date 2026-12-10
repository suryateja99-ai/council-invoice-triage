import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY_SETTINGS } from '../../data/councilSeed';
import type { ExtractedInvoice, LedgerEntry } from '../../types/invoice';
import { attachFieldConfusions, getActiveConfusions } from '../confusionDetector';
import { parseInvoiceTextHeuristically } from '../heuristicParser';
import { verifyInvoice } from '../verifyInvoice';

const TEST_LEDGER: LedgerEntry[] = [
  {
    id: 'led-101',
    vendorName: 'Apex Civil Works Ltd',
    vendorTaxId: '91 402 558 773',
    invoiceNumber: 'INV-2026-0418',
    purchaseOrderNumber: 'PO-88412',
    invoiceDate: '2026-12-07',
    totalAmount: 4290.0,
    currency: 'AUD',
    status: 'paid',
    processedAt: '2026-12-08T09:42:00Z',
    processedBy: 'AP Clerk',
  },
  {
    id: 'led-103',
    vendorName: 'ClearWater Municipal Plumbing Services',
    vendorTaxId: '18 774 620 889',
    invoiceNumber: 'CW-9921',
    purchaseOrderNumber: 'PO-88519',
    invoiceDate: '2026-12-08',
    totalAmount: 1320.0,
    currency: 'AUD',
    status: 'paid',
    processedAt: '2026-12-09T11:05:00Z',
    processedBy: 'AP Clerk',
  },
];

function makeCleanInvoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    documentType: 'invoice',
    vendorName: { value: 'GreenSpace Parks & Arboriculture Pty Ltd', confidence: 'high' },
    vendorTaxId: { value: '42 819 304 112', confidence: 'high' },
    vendorBankAccount: { value: '062-104 / 2840 9112', confidence: 'high' },
    invoiceNumber: { value: 'GS-2026-1190', confidence: 'high' },
    purchaseOrderNumber: { value: 'PO-88601', confidence: 'high' },
    invoiceDate: { value: '2026-12-09', confidence: 'high' },
    dueDate: { value: '2027-01-08', confidence: 'high' },
    currency: { value: 'AUD', confidence: 'high' },
    paymentTerms: { value: 'Net 30', confidence: 'high' },
    subtotal: { value: 2400.0, confidence: 'high' },
    taxAmount: { value: 240.0, confidence: 'high' },
    totalAmount: { value: 2640.0, confidence: 'high' },
    lineItems: [
      {
        id: 'li-1',
        description: 'Reserve mowing',
        quantity: 12,
        unitPrice: 125.0,
        taxRate: 10,
        lineTotal: 1500.0,
        confidence: 'high',
      },
      {
        id: 'li-2',
        description: 'Arborist clearance',
        quantity: 6,
        unitPrice: 150.0,
        taxRate: 10,
        lineTotal: 900.0,
        confidence: 'high',
      },
    ],
    extractionNotes: [],
    ...overrides,
  };
}

describe('verifyInvoice deterministic triage engine', () => {
  it('approves a clean invoice with empty initial ledger', () => {
    const result = verifyInvoice({
      invoice: makeCleanInvoice(),
      fileSha256: 'abc123',
      ledger: [],
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('SAFE_TO_APPROVE');
    expect(result.trustScore).toBe(100);
    expect(result.duplicateReport?.invoicesScannedCount).toBe(0);
  });

  it('approves a clean invoice and computes high category confidence scores', () => {
    const result = verifyInvoice({
      invoice: makeCleanInvoice(),
      fileSha256: 'abc123',
      ledger: TEST_LEDGER,
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('SAFE_TO_APPROVE');
    expect(result.trustScore).toBe(100);
    expect(result.duplicateMatches).toHaveLength(0);
    expect(result.duplicateReport?.lookbackDays).toBe(5);
    expect(result.duplicateReport?.invoicesScannedCount).toBe(2);
    expect(result.categoryScores.overallAiConfidence).toBeGreaterThanOrEqual(90);
    expect(result.checks.every((c) => c.severity === 'pass')).toBe(true);
  });

  it('places a HOLD on an exact duplicate invoice within the 5-day comparison window', () => {
    const dup = makeCleanInvoice({
      vendorName: { value: 'Apex Civil Works Ltd', confidence: 'high' },
      vendorTaxId: { value: '91 402 558 773', confidence: 'high' },
      vendorBankAccount: { value: '032-008 / 7741 3309', confidence: 'high' },
      invoiceNumber: { value: 'INV-2026-0418', confidence: 'high' },
      invoiceDate: { value: '2026-12-07', confidence: 'high' },
      subtotal: { value: 3900, confidence: 'high' },
      taxAmount: { value: 390, confidence: 'high' },
      totalAmount: { value: 4290, confidence: 'high' },
      lineItems: [
        {
          id: 'li-1',
          description: 'Road patching',
          quantity: 26,
          unitPrice: 150,
          taxRate: 10,
          lineTotal: 3900,
          confidence: 'high',
        },
      ],
    });

    const result = verifyInvoice({
      invoice: dup,
      ledger: TEST_LEDGER,
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('HOLD');
    expect(result.duplicateMatches).toHaveLength(1);
    expect(result.duplicateMatches[0].matchType).toBe('exact_invoice');
  });

  it('catches OCR homoglyph near-duplicate invoice numbers (O vs 0)', () => {
    const homoglyph = makeCleanInvoice({
      vendorName: { value: 'Apex Civil Works', confidence: 'high' },
      vendorTaxId: { value: '', confidence: 'low' },
      vendorBankAccount: { value: '032-008 / 7741 3309', confidence: 'high' },
      invoiceNumber: { value: 'INV-2026-O418', confidence: 'medium' },
      invoiceDate: { value: '2026-12-08', confidence: 'high' },
      subtotal: { value: 3900, confidence: 'high' },
      taxAmount: { value: 390, confidence: 'high' },
      totalAmount: { value: 4290, confidence: 'high' },
      lineItems: [
        {
          id: 'li-1',
          description: 'Road patching',
          quantity: 26,
          unitPrice: 150,
          taxRate: 10,
          lineTotal: 3900,
          confidence: 'high',
        },
      ],
    });

    const result = verifyInvoice({
      invoice: homoglyph,
      ledger: TEST_LEDGER,
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('HOLD');
    expect(result.duplicateMatches[0].matchType).toBe('near_invoice_number');
  });

  it('catches same vendor + exact total within date window even with different invoice number', () => {
    const nearAmount = makeCleanInvoice({
      vendorName: { value: 'ClearWater Municipal Plumbing Services', confidence: 'high' },
      vendorTaxId: { value: '18 774 620 889', confidence: 'high' },
      vendorBankAccount: { value: '012-401 / 9033 1284', confidence: 'high' },
      invoiceNumber: { value: 'CW-9921-COPY', confidence: 'high' },
      invoiceDate: { value: '2026-12-09', confidence: 'high' },
      subtotal: { value: 1200, confidence: 'high' },
      taxAmount: { value: 120, confidence: 'high' },
      totalAmount: { value: 1320, confidence: 'high' },
      lineItems: [
        {
          id: 'li-1',
          description: 'Repair',
          quantity: 1,
          unitPrice: 1200,
          taxRate: 10,
          lineTotal: 1200,
          confidence: 'high',
        },
      ],
    });

    const result = verifyInvoice({
      invoice: nearAmount,
      ledger: TEST_LEDGER,
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('HOLD');
    expect(result.duplicateMatches[0].matchType).toBe('same_vendor_amount_date');
  });

  it('places a HOLD when line items do not reconcile with subtotal/total', () => {
    const mathError = makeCleanInvoice({
      vendorName: { value: 'MetroFleet Workshop & Repairs Pty Ltd', confidence: 'high' },
      vendorTaxId: { value: '67 310 992 405', confidence: 'high' },
      invoiceNumber: { value: 'MF-4409', confidence: 'high' },
      subtotal: { value: 3600, confidence: 'high' },
      taxAmount: { value: 360, confidence: 'high' },
      totalAmount: { value: 3960, confidence: 'high' },
    });

    const result = verifyInvoice({
      invoice: mathError,
      ledger: TEST_LEDGER,
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('HOLD');
    const mathCheck = result.checks.find((c) => c.id === 'math-check');
    expect(mathCheck?.severity).toBe('fail');
  });

  it('flags NEEDS_HUMAN_LOOK when PO is missing or amount exceeds clerk limit', () => {
    const overLimit = makeCleanInvoice({
      purchaseOrderNumber: { value: '', confidence: 'medium' },
      subtotal: { value: 6800, confidence: 'high' },
      taxAmount: { value: 680, confidence: 'high' },
      totalAmount: { value: 7480, confidence: 'high' },
      lineItems: [
        {
          id: 'li-1',
          description: 'Concrete footpath slab',
          quantity: 40,
          unitPrice: 170,
          taxRate: 10,
          lineTotal: 6800,
          confidence: 'high',
        },
      ],
    });

    const result = verifyInvoice({
      invoice: overLimit,
      ledger: TEST_LEDGER,
      policy: DEFAULT_POLICY_SETTINGS,
      referenceDateIso: '2026-12-10',
    });

    expect(result.verdict).toBe('NEEDS_HUMAN_LOOK');
    const policyCheck = result.checks.find((c) => c.id === 'policy-check');
    expect(policyCheck?.severity).toBe('warn');
  });
});

describe('confusionDetector ("B" vs "8" spotlight callouts)', () => {
  it('flags B vs 8 ambiguity on OCR scans and attaches exact word bounding box', () => {
    const inv = makeCleanInvoice({
      invoiceNumber: { value: 'CW-B042', confidence: 'medium' },
    });
    const enriched = attachFieldConfusions(
      inv,
      [
        {
          text: 'CW-B042',
          page: 1,
          xPct: 55,
          yPct: 16,
          wPct: 14,
          hPct: 3,
          confidence: 74,
        },
      ],
      true,
    );

    const active = getActiveConfusions(enriched);
    expect(active.length).toBeGreaterThan(0);
    const invConf = active.find((c) => c.fieldKey === 'invoiceNumber');
    expect(invConf?.question).toContain('"B" or "8"');
    expect(invConf?.alternatives).toEqual(['CW-B042', 'CW-8042']);
    expect(invConf?.bbox?.page).toBe(1);
    expect(invConf?.bbox?.xPct).toBeCloseTo(53.8, 1);
  });
});

describe('parseInvoiceTextHeuristically', () => {
  it('extracts structured fields and line items from invoice text', () => {
    const sampleText = `
      GreenSpace Parks & Arboriculture Pty Ltd   TAX INVOICE
      ABN: 42 819 304 112
      Invoice Number: GS-2026-1190
      Invoice Date: 2026-12-04
      Due Date: 2027-01-03
      Purchase Order: PO-88601
      Payment Terms: Net 30
      Riverfront Reserve turf mowing 12 $125.00 $1500.00
      Storm limb clearance 6 $150.00 $900.00
      Subtotal: $2400.00
      GST (10%): $240.00
      Total Due (AUD): $2640.00
      BSB: 062-104 Account: 2840 9112
    `;

    const parsed = parseInvoiceTextHeuristically(sampleText, { isOcr: false });
    expect(parsed.vendorName.value).toBe('GreenSpace Parks & Arboriculture Pty Ltd');
    expect(parsed.invoiceNumber.value).toBe('GS-2026-1190');
    expect(parsed.purchaseOrderNumber.value).toBe('PO-88601');
    expect(parsed.invoiceDate.value).toBe('2026-12-04');
    expect(parsed.dueDate.value).toBe('2027-01-03');
    expect(parsed.subtotal.value).toBe(2400);
    expect(parsed.taxAmount.value).toBe(240);
    expect(parsed.totalAmount.value).toBe(2640);
    expect(parsed.lineItems).toHaveLength(2);
    expect(parsed.vendorBankAccount.value).toContain('062-104');
  });

  it('extracts multi-line grid headers, GBP currency, and lump-sum table rows', () => {
    const gridInvoice = `
      TAX INVOICE
      Oakridge Engineering Services Ltd
      VAT No: GB 992 1044 21
      Bill To: City Council Accounts Payable
      Invoice Number
      OAK-2026-771
      Invoice Date
      10 Dec 2026
      Due Date
      09 Jan 2027
      Purchase Order
      PO-44109
      Description   Qty   Rate   Amount
      Bridge barrier safety inspection   £1,200.00
      Sub-Total
      £1,200.00
      VAT (20%)
      £240.00
      Total Payable
      £1,440.00
      Sort Code: 20-44-10 Account No: 88210491
    `;

    const parsed = parseInvoiceTextHeuristically(gridInvoice, { isOcr: false });
    expect(parsed.vendorName.value).toBe('Oakridge Engineering Services Ltd');
    expect(parsed.vendorTaxId.value).toBe('GB 992 1044 21');
    expect(parsed.invoiceNumber.value).toBe('OAK-2026-771');
    expect(parsed.invoiceDate.value).toBe('2026-12-10');
    expect(parsed.dueDate.value).toBe('2027-01-09');
    expect(parsed.purchaseOrderNumber.value).toBe('PO-44109');
    expect(parsed.currency.value).toBe('GBP');
    expect(parsed.subtotal.value).toBe(1200);
    expect(parsed.taxAmount.value).toBe(240);
    expect(parsed.totalAmount.value).toBe(1440);
    expect(parsed.lineItems).toHaveLength(1);
    expect(parsed.lineItems[0].description).toBe('Bridge barrier safety inspection');
    expect(parsed.lineItems[0].lineTotal).toBe(1200);
    expect(parsed.vendorBankAccount.value).toContain('20-44-10');
  });
});
