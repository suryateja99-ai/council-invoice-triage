import type { InvoiceReviewItem, LedgerEntry, PolicySettings } from '../types/invoice';

const DB_NAME = 'civicledger_ap_db';
const DB_VERSION = 1;
const STORE_NAME = 'app_state';

export interface PersistedWorkspaceState {
  ledger: LedgerEntry[];
  queue: InvoiceReviewItem[];
  settings: PolicySettings;
  selectedId: string | null;
  updatedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore storage failures in restricted environments
  }
}

export async function pushCloudWorkspace(
  syncUrl: string,
  syncToken: string,
  state: PersistedWorkspaceState,
): Promise<void> {
  const url = syncUrl.trim();
  if (!url) return;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (syncToken.trim()) {
    headers.Authorization = `Bearer ${syncToken.trim()}`;
  }
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: JSON.stringify(state),
  });
  if (!res.ok) {
    throw new Error(`Cloud sync save failed (${res.status})`);
  }
}

export async function pullCloudWorkspace(
  syncUrl: string,
  syncToken: string,
): Promise<Partial<PersistedWorkspaceState> | null> {
  const url = syncUrl.trim();
  if (!url) return null;
  const headers: Record<string, string> = {};
  if (syncToken.trim()) {
    headers.Authorization = `Bearer ${syncToken.trim()}`;
  }
  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(`Cloud sync load failed (${res.status})`);
  }
  const data = (await res.json()) as Partial<PersistedWorkspaceState> | null;
  return data;
}
