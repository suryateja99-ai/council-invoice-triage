const CORP_SUFFIXES = [
  'pty ltd',
  'pty. ltd.',
  'proprietary limited',
  'limited',
  'ltd',
  'inc',
  'llc',
  'plc',
  'co',
  'corp',
];

export function normalizeVendorName(name: string): string {
  let cleaned = name.toLowerCase().trim();
  cleaned = cleaned.replace(/[&,.']/g, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  for (const suffix of CORP_SUFFIXES) {
    const pattern = new RegExp(`\\b${suffix.replace(/\./g, '\\.')}$`, 'i');
    cleaned = cleaned.replace(pattern, '').trim();
  }
  return cleaned.replace(/[^a-z0-9]/g, '');
}

export function normalizeInvoiceNumber(inv: string): string {
  return inv.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Normalizes common OCR lookalikes (O/0, I/L/1, B/8, S/5) to catch near-duplicate
 * invoice numbers across scanned PDFs.
 */
export function homoglyphNormalizeInvoiceNumber(inv: string): string {
  return normalizeInvoiceNumber(inv)
    .replace(/[OQ]/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '8');
}

export function normalizeTaxId(taxId: string): string {
  return taxId.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeBankAccount(account: string): string {
  return account
    .toUpperCase()
    .replace(/\b(BSB|ACC|ACCT|ACCOUNT|NO|NUMBER)\b/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function toValidIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseFlexibleDateToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return toValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY or DD-MM-YYYY (Council/Commonwealth default) or MM/DD/YYYY when second part > 12
  const slashMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (slashMatch) {
    let first = Number(slashMatch[1]);
    let second = Number(slashMatch[2]);
    let year = Number(slashMatch[3]);
    if (year < 100) year += 2000;
    if (second > 12 && first <= 12) {
      // Unambiguously MM/DD/YYYY
      return toValidIsoDate(year, first, second);
    }
    return toValidIsoDate(year, second, first);
  }

  // DD MMM YYYY or DD-MMM-YYYY
  const textMatch = trimmed.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{2,4})$/);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const month = MONTH_MAP[textMatch[2].toLowerCase()];
    let year = Number(textMatch[3]);
    if (year < 100) year += 2000;
    if (month) return toValidIsoDate(year, month, day);
  }

  // MMM DD, YYYY
  const usTextMatch = trimmed.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (usTextMatch) {
    const month = MONTH_MAP[usTextMatch[1].toLowerCase()];
    const day = Number(usTextMatch[2]);
    const year = Number(usTextMatch[3]);
    if (month) return toValidIsoDate(year, month, day);
  }

  return null;
}

export function daysBetweenIso(aIso: string, bIso: string): number {
  const a = Date.parse(`${aIso}T00:00:00Z`);
  const b = Date.parse(`${bIso}T00:00:00Z`);
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function formatMoney(amount: number | null | undefined, currency = 'AUD'): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  try {
    return new Intl.NumberFormat('en-AU', {
      style: 'currency',
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : 'AUD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}
