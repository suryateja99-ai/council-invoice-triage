import type { InvoiceReviewItem } from '../types/invoice';

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildPaymentCsv(items: InvoiceReviewItem[]): string {
  const headers = [
    'ReviewStatus',
    'TriageVerdict',
    'TrustScore',
    'VendorName',
    'VendorTaxId',
    'VendorBankAccount',
    'InvoiceNumber',
    'PurchaseOrderNumber',
    'InvoiceDate',
    'DueDate',
    'Currency',
    'Subtotal',
    'TaxAmount',
    'TotalAmount',
    'LineItemCount',
    'SourceFile',
    'FileSha256',
    'OverrideReason',
    'ClerkNotes',
  ];

  const rows = items.map((item) => {
    const e = item.extracted;
    return [
      item.reviewStatus,
      item.triage.verdict,
      item.triage.trustScore,
      e.vendorName.value,
      e.vendorTaxId.value,
      e.vendorBankAccount.value,
      e.invoiceNumber.value,
      e.purchaseOrderNumber.value,
      e.invoiceDate.value,
      e.dueDate.value,
      e.currency.value,
      e.subtotal.value ?? '',
      e.taxAmount.value ?? '',
      e.totalAmount.value ?? '',
      e.lineItems.length,
      item.fileName,
      item.fileSha256,
      item.overrideReason ?? '',
      item.clerkNotes,
    ]
      .map(csvEscape)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function buildAuditJson(item: InvoiceReviewItem): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    fileName: item.fileName,
    fileSha256: item.fileSha256,
    engineLabel: item.engineLabel,
    reviewStatus: item.reviewStatus,
    overrideReason: item.overrideReason ?? null,
    clerkNotes: item.clerkNotes,
    triage: item.triage,
    extractedFields: item.extracted,
    auditTrail: item.auditTrail,
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
