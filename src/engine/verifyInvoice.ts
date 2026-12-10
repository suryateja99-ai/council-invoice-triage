import type {
  CategoryConfidenceScores,
  ConfidenceLevel,
  DuplicateComparisonReport,
  ExtractedField,
  ExtractedInvoice,
  LedgerEntry,
  PolicySettings,
  TriageResult,
  TriageVerdict,
  VerificationCheck,
} from '../types/invoice';
import { getActiveConfusions } from './confusionDetector';
import { runDuplicateComparison } from './duplicateApi';
import {
  daysBetweenIso,
  formatMoney,
  parseFlexibleDateToIso,
  roundMoney,
} from './normalize';

export interface VerifyInvoiceContext {
  invoice: ExtractedInvoice;
  fileSha256?: string;
  ledger: LedgerEntry[];
  policy: PolicySettings;
  /** Optional pre-fetched duplicate report from async duplicate comparison API */
  precomputedDuplicateReport?: DuplicateComparisonReport;
  /** Optional override for "today" (YYYY-MM-DD) to keep tests deterministic */
  referenceDateIso?: string;
}

function fieldConfidenceScore(
  field: ExtractedField<unknown>,
  required = true,
): number {
  const isEmpty =
    field.value === null ||
    field.value === undefined ||
    String(field.value).trim() === '';
  if (isEmpty) return required ? 0 : 65;
  if (field.editedByClerk || field.confusion?.resolved) return 100;
  const map: Record<ConfidenceLevel, number> = {
    high: 96,
    medium: 74,
    low: 42,
  };
  let base = map[field.confidence];
  if (field.confusion && !field.confusion.resolved) {
    base = Math.min(base, 68);
  }
  return base;
}

function computeCategoryScores(invoice: ExtractedInvoice): CategoryConfidenceScores {
  const vendor = Math.round(
    (fieldConfidenceScore(invoice.vendorName, true) * 0.5 +
      fieldConfidenceScore(invoice.vendorTaxId, false) * 0.25 +
      fieldConfidenceScore(invoice.vendorBankAccount, false) * 0.25),
  );
  const identifiers = Math.round(
    fieldConfidenceScore(invoice.invoiceNumber, true) * 0.65 +
      fieldConfidenceScore(invoice.purchaseOrderNumber, false) * 0.35,
  );
  const dates = Math.round(
    fieldConfidenceScore(invoice.invoiceDate, true) * 0.6 +
      fieldConfidenceScore(invoice.dueDate, false) * 0.4,
  );

  const lineAvg =
    invoice.lineItems.length > 0
      ? invoice.lineItems.reduce((acc, li) => {
          const s = li.confidence === 'high' ? 96 : li.confidence === 'medium' ? 74 : 42;
          return acc + (li.mathValid === false ? Math.min(s, 45) : s);
        }, 0) / invoice.lineItems.length
      : 55;

  const financials = Math.round(
    fieldConfidenceScore(invoice.totalAmount, true) * 0.45 +
      fieldConfidenceScore(invoice.subtotal, false) * 0.2 +
      fieldConfidenceScore(invoice.taxAmount, false) * 0.15 +
      lineAvg * 0.2,
  );

  const overallAiConfidence = Math.round(
    vendor * 0.25 + identifiers * 0.25 + dates * 0.2 + financials * 0.3,
  );

  return {
    vendor,
    identifiers,
    dates,
    financials,
    overallAiConfidence,
  };
}

export function verifyInvoice(ctx: VerifyInvoiceContext): TriageResult {
  const { invoice, fileSha256, ledger, policy } = ctx;
  const todayIso = ctx.referenceDateIso ?? new Date().toISOString().slice(0, 10);
  const currency = invoice.currency.value || 'AUD';
  const checks: VerificationCheck[] = [];
  const reasons: string[] = [];

  // 1. DUPLICATE COMPARISON API (uploaded extracted JSON vs stored ledger in lookback window)
  const duplicateReport =
    ctx.precomputedDuplicateReport ??
    runDuplicateComparison({
      invoice,
      fileSha256,
      ledger,
      policy,
      referenceDateIso: todayIso,
    });
  const duplicateMatches = duplicateReport.matches;

  if (duplicateMatches.length > 0) {
    const first = duplicateMatches[0];
    checks.push({
      id: 'dup-check',
      category: 'duplicate',
      label: 'Duplicate & Double-Pay Check',
      severity: 'fail',
      summary: `${duplicateMatches.length} duplicate match(es) across ${duplicateReport.invoicesScannedCount} checked invoices (last ${duplicateReport.lookbackDays || 'all'} days)`,
      details: first.explanation,
    });
    reasons.push(`Duplicate risk: ${first.explanation}`);
  } else {
    checks.push({
      id: 'dup-check',
      category: 'duplicate',
      label: 'Duplicate & Double-Pay Check',
      severity: 'pass',
      summary: `Compared JSON vs ${duplicateReport.invoicesScannedCount} stored invoice(s) (last ${duplicateReport.lookbackDays > 0 ? `${duplicateReport.lookbackDays} days` : 'all history'}) — 0 duplicates`,
    });
  }

  // 2. ARITHMETIC RECONCILIATION
  let computedLineSum: number | null = null;
  const lineErrors: string[] = [];

  if (invoice.lineItems.length > 0) {
    let sum = 0;
    let hasLineTotal = false;
    invoice.lineItems.forEach((item, idx) => {
      if (item.lineTotal !== null) {
        sum += item.lineTotal;
        hasLineTotal = true;
      }
      if (item.quantity !== null && item.unitPrice !== null && item.lineTotal !== null) {
        const expected = roundMoney(item.quantity * item.unitPrice);
        const diff = Math.abs(expected - item.lineTotal);
        if (diff > policy.roundingTolerance) {
          item.mathValid = false;
          item.mathNote = `Expected ${formatMoney(expected, currency)} (${item.quantity} × ${item.unitPrice})`;
          lineErrors.push(
            `Line ${idx + 1} (${item.description || 'item'}): ${item.quantity} × ${item.unitPrice} = ${expected.toFixed(2)}, stated ${item.lineTotal.toFixed(2)}`,
          );
        } else {
          item.mathValid = true;
          item.mathNote = undefined;
        }
      }
    });
    if (hasLineTotal) {
      computedLineSum = roundMoney(sum);
    }
  }

  const sub = invoice.subtotal.value;
  const tax = invoice.taxAmount.value;
  const tot = invoice.totalAmount.value;
  let computedTotal: number | null = null;

  if (sub !== null && tax !== null) {
    computedTotal = roundMoney(sub + tax);
  } else if (computedLineSum !== null && tax !== null) {
    computedTotal = roundMoney(computedLineSum + tax);
  } else if (sub !== null) {
    computedTotal = roundMoney(sub);
  }

  const mathIssues: string[] = [...lineErrors];
  if (computedLineSum !== null && sub !== null) {
    const diff = Math.abs(computedLineSum - sub);
    if (diff > policy.roundingTolerance) {
      mathIssues.push(
        `Line items sum to ${formatMoney(computedLineSum, currency)} but stated subtotal is ${formatMoney(sub, currency)} (diff ${formatMoney(diff, currency)})`,
      );
    }
  }
  if (sub !== null && tax !== null && tot !== null) {
    const expectedTotal = roundMoney(sub + tax);
    const diff = Math.abs(expectedTotal - tot);
    if (diff > policy.roundingTolerance) {
      mathIssues.push(
        `Subtotal (${formatMoney(sub, currency)}) + Tax (${formatMoney(tax, currency)}) = ${formatMoney(expectedTotal, currency)}, but stated total is ${formatMoney(tot, currency)}`,
      );
    }
  } else if (computedLineSum !== null && tax === null && tot !== null) {
    const diff = Math.abs(computedLineSum - tot);
    if (diff > policy.roundingTolerance) {
      mathIssues.push(
        `Line items sum to ${formatMoney(computedLineSum, currency)} but stated total is ${formatMoney(tot, currency)} with no tax figure extracted`,
      );
    }
  }

  if (tot === null) {
    checks.push({
      id: 'math-check',
      category: 'math',
      label: 'Arithmetic Reconciliation',
      severity: 'fail',
      summary: 'Total amount missing or unreadable',
      details: 'Cannot verify invoice total without a numeric Total Amount.',
    });
    reasons.push('Missing total amount: unable to extract a reliable payable total.');
  } else if (mathIssues.length > 0) {
    checks.push({
      id: 'math-check',
      category: 'math',
      label: 'Arithmetic Reconciliation',
      severity: 'fail',
      summary: `${mathIssues.length} math discrepancy found`,
      details: mathIssues.join(' • '),
    });
    reasons.push(`Math mismatch: ${mathIssues[0]}`);
  } else if (invoice.lineItems.length === 0) {
    checks.push({
      id: 'math-check',
      category: 'math',
      label: 'Arithmetic Reconciliation',
      severity: 'warn',
      summary: 'No line items extracted to cross-check subtotal/total',
      details: 'Verify line-item breakdown on the source document before approving.',
    });
    reasons.push('Line items were not structured cleanly; check subtotal against the source PDF/scan.');
  } else {
    checks.push({
      id: 'math-check',
      category: 'math',
      label: 'Arithmetic Reconciliation',
      severity: 'pass',
      summary: `Lines (${formatMoney(computedLineSum ?? sub, currency)}) + Tax (${formatMoney(tax ?? 0, currency)}) = ${formatMoney(tot, currency)}`,
    });
  }

  // 3. DATE VALIDATION
  const invDateIso = parseFlexibleDateToIso(invoice.invoiceDate.value);
  const dueDateIso = parseFlexibleDateToIso(invoice.dueDate.value);
  const dateWarnings: string[] = [];
  if (!invDateIso) {
    dateWarnings.push('Invoice date is missing or unparseable');
  } else {
    const ageDays = daysBetweenIso(invDateIso, todayIso);
    if (ageDays < -7) {
      dateWarnings.push(`Invoice date (${invDateIso}) is more than 7 days in the future`);
    } else if (ageDays > policy.staleInvoiceDays) {
      dateWarnings.push(`Stale invoice: dated ${ageDays} days ago (threshold ${policy.staleInvoiceDays} days)`);
    }
    if (dueDateIso && daysBetweenIso(invDateIso, dueDateIso) < 0) {
      dateWarnings.push(`Due date (${dueDateIso}) is earlier than invoice date (${invDateIso})`);
    }
  }

  if (!invDateIso) {
    checks.push({
      id: 'date-check',
      category: 'dates',
      label: 'Invoice & Due Dates',
      severity: 'warn',
      summary: 'Invoice date missing or needs formatting verification',
      details: dateWarnings.join(' • '),
    });
    reasons.push('Invoice date could not be verified automatically.');
  } else if (dateWarnings.length > 0) {
    checks.push({
      id: 'date-check',
      category: 'dates',
      label: 'Invoice & Due Dates',
      severity: 'warn',
      summary: dateWarnings[0],
      details: dateWarnings.join(' • '),
    });
    reasons.push(dateWarnings[0]);
  } else {
    checks.push({
      id: 'date-check',
      category: 'dates',
      label: 'Invoice & Due Dates',
      severity: 'pass',
      summary: `Issued ${invDateIso}${dueDateIso ? `, due ${dueDateIso}` : ''}`,
    });
  }

  // 4. SUPPLIER & PAYMENT DETAILS CHECK
  if (!invoice.vendorName.value.trim()) {
    checks.push({
      id: 'vendor-check',
      category: 'vendor',
      label: 'Supplier & Payment Details',
      severity: 'fail',
      summary: 'Supplier name missing',
      details: 'Cannot identify supplier or run duplicate vendor checks without a supplier name.',
    });
    reasons.push('Supplier name is missing.');
  } else {
    checks.push({
      id: 'vendor-check',
      category: 'vendor',
      label: 'Supplier & Payment Details',
      severity: 'pass',
      summary: `Supplier "${invoice.vendorName.value}"${invoice.vendorBankAccount.value.trim() ? ' (bank details captured)' : ''}`,
    });
  }

  // 5. REQUIRED FIELDS, CONFIDENCE & UNRESOLVED CHARACTER CONFUSIONS
  const criticalFields: Array<{ label: string; value: unknown; conf: string }> = [
    { label: 'Vendor Name', value: invoice.vendorName.value, conf: invoice.vendorName.confidence },
    { label: 'Invoice Number', value: invoice.invoiceNumber.value, conf: invoice.invoiceNumber.confidence },
    { label: 'Invoice Date', value: invoice.invoiceDate.value, conf: invoice.invoiceDate.confidence },
    { label: 'Total Amount', value: invoice.totalAmount.value, conf: invoice.totalAmount.confidence },
  ];

  const missingCritical = criticalFields
    .filter((f) => f.value === null || f.value === undefined || String(f.value).trim() === '')
    .map((f) => f.label);
  const lowConfFields = criticalFields.filter((f) => f.conf === 'low').map((f) => f.label);
  const mediumConfFields = criticalFields.filter((f) => f.conf === 'medium').map((f) => f.label);
  const activeConfusions = getActiveConfusions(invoice);

  if (missingCritical.length > 0) {
    checks.push({
      id: 'conf-check',
      category: 'confidence',
      label: 'Extraction Completeness & Confidence',
      severity: 'fail',
      summary: `Missing required field(s): ${missingCritical.join(', ')}`,
    });
    reasons.push(`Missing required field(s): ${missingCritical.join(', ')}.`);
  } else if (activeConfusions.length > 0) {
    checks.push({
      id: 'conf-check',
      category: 'confidence',
      label: 'Extraction Completeness & Confidence',
      severity: 'warn',
      summary: `${activeConfusions.length} area(s) flagged for character/field confirmation`,
      details: activeConfusions.map((c) => c.question).join(' • '),
    });
    reasons.push(activeConfusions[0].question);
  } else if (lowConfFields.length > 0) {
    checks.push({
      id: 'conf-check',
      category: 'confidence',
      label: 'Extraction Completeness & Confidence',
      severity: 'warn',
      summary: `Low AI/OCR confidence on: ${lowConfFields.join(', ')}`,
      details: 'Verify these highlighted fields directly against the scanned document.',
    });
    reasons.push(`Low extraction confidence on ${lowConfFields.join(', ')}.`);
  } else if (mediumConfFields.length > 0) {
    checks.push({
      id: 'conf-check',
      category: 'confidence',
      label: 'Extraction Completeness & Confidence',
      severity: 'warn',
      summary: `Medium confidence on: ${mediumConfFields.join(', ')}`,
      details: 'Quick visual check recommended against the document viewer.',
    });
    reasons.push(`Medium confidence on ${mediumConfFields.join(', ')} — confirm against document.`);
  } else {
    checks.push({
      id: 'conf-check',
      category: 'confidence',
      label: 'Extraction Completeness & Confidence',
      severity: 'pass',
      summary: 'High confidence across all critical invoice fields',
    });
  }

  // 6. COUNCIL POLICY CHECKS
  const policyWarnings: string[] = [];
  if (invoice.documentType === 'credit_note' || (tot !== null && tot < 0)) {
    policyWarnings.push('Document appears to be a Credit Note / negative adjustment — route for credit allocation rather than standard payment run');
  }
  if (policy.requirePurchaseOrder && !invoice.purchaseOrderNumber.value.trim()) {
    policyWarnings.push('No Purchase Order (PO) number detected');
  }
  if (tot !== null && tot > policy.clerkApprovalLimit) {
    policyWarnings.push(
      `Total ${formatMoney(tot, currency)} exceeds clerk auto-triage limit (${formatMoney(policy.clerkApprovalLimit, currency)}) — requires supervisor sign-off`,
    );
  }

  if (policyWarnings.length > 0) {
    checks.push({
      id: 'policy-check',
      category: 'policy',
      label: 'Council Delegation & PO Policy',
      severity: 'warn',
      summary: policyWarnings[0],
      details: policyWarnings.join(' • '),
    });
    policyWarnings.forEach((w) => reasons.push(w));
  } else {
    checks.push({
      id: 'policy-check',
      category: 'policy',
      label: 'Council Delegation & PO Policy',
      severity: 'pass',
      summary: `PO ${invoice.purchaseOrderNumber.value || 'N/A'} present; within ${formatMoney(policy.clerkApprovalLimit, currency)} clerk authority`,
    });
  }

  // FINAL VERDICT & SCORES
  const hasFail = checks.some((c) => c.severity === 'fail');
  const hasWarn = checks.some((c) => c.severity === 'warn');

  let verdict: TriageVerdict = 'SAFE_TO_APPROVE';
  let headline = 'Safe to approve — all deterministic checks and duplicate comparisons passed';

  if (hasFail) {
    verdict = 'HOLD';
    headline =
      duplicateMatches.length > 0
        ? 'HOLD — Possible duplicate invoice detected by Duplicate Comparison API'
        : 'HOLD — Critical verification failure requires investigation';
  } else if (hasWarn) {
    verdict = 'NEEDS_HUMAN_LOOK';
    headline = 'Needs human look — confirm highlighted areas or policy warnings before payment';
  }

  let score = 100;
  for (const c of checks) {
    if (c.severity === 'fail') score -= 35;
    else if (c.severity === 'warn') score -= 14;
  }
  const trustScore = Math.max(5, Math.min(100, score));
  const categoryScores = computeCategoryScores(invoice);

  return {
    verdict,
    headline,
    reasons,
    checks,
    duplicateMatches,
    duplicateReport,
    categoryScores,
    computedLineSum,
    computedTotal,
    trustScore,
  };
}
