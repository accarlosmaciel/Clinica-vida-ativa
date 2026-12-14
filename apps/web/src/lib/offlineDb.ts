import type { OutboxMutation, Patient, QueueSnapshot, User } from '@vida-ativa/shared';

const DB_NAME = 'clinica-vida-ativa-offline';
const DB_VERSION = 1;
const LS_PREFIX = 'vida-ativa:';

export interface StoredSession {
  token: string;
  user: User;
}

const memoryFallback = new Map<string, unknown>();

function lsGet<T>(key: string): T | null {
  if (memoryFallback.has(key)) {
    return (memoryFallback.get(key) as T) ?? null;
  }
  try {
    const raw = window.localStorage.getItem(`${LS_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function lsSet<T>(key: string, value: T): void {
  memoryFallback.set(key, value);
  try {
    window.localStorage.setItem(`${LS_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // ignore quota / private mode errors
  }
}

function lsDelete(key: string): void {
  memoryFallback.delete(key);
  try {
    window.localStorage.removeItem(`${LS_PREFIX}${key}`);
  } catch {
    // ignore
  }
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'clientMutationId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    } catch (err) {
      reject(err);
    }
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? lsGet<T>(key));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return lsGet<T>(key);
  }
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  lsSet(key, value);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage/memory fallback already updated
  }
}

async function kvDelete(key: string): Promise<void> {
  lsDelete(key);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage/memory fallback already updated
  }
}

export const offlineDb = {
  getSession: () => kvGet<StoredSession>('session'),
  setSession: (session: StoredSession) => kvSet('session', session),
  clearSession: () => kvDelete('session'),

  getSnapshot: () => kvGet<QueueSnapshot>('snapshot'),
  setSnapshot: (snapshot: QueueSnapshot) => kvSet('snapshot', snapshot),

  getPatients: async (): Promise<Patient[]> => (await kvGet<Patient[]>('patients')) ?? [],
  setPatients: (patients: Patient[]) => kvSet('patients', patients),

  async nextOfflineSequence(): Promise<number> {
    const current = (await kvGet<number>('offlineSeq')) ?? 0;
    const next = current + 1;
    await kvSet('offlineSeq', next);
    return next;
  },

  async getOutbox(): Promise<OutboxMutation[]> {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('outbox', 'readonly');
        const req = tx.objectStore('outbox').getAll();
        req.onsuccess = () => {
          const items = (req.result as OutboxMutation[]) ?? [];
          items.sort((a, b) => a.clientTimestamp.localeCompare(b.clientTimestamp));
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      const items = lsGet<OutboxMutation[]>('outbox') ?? [];
      items.sort((a, b) => a.clientTimestamp.localeCompare(b.clientTimestamp));
      return items;
    }
  },

  async enqueueOutbox(mutation: OutboxMutation): Promise<void> {
    const current = lsGet<OutboxMutation[]>('outbox') ?? [];
    lsSet('outbox', [...current.filter((m) => m.clientMutationId !== mutation.clientMutationId), mutation]);
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('outbox', 'readwrite');
        tx.objectStore('outbox').put(mutation);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // fallback already saved
    }
  },

  async removeOutboxItems(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const current = lsGet<OutboxMutation[]>('outbox') ?? [];
    lsSet(
      'outbox',
      current.filter((m) => !idSet.has(m.clientMutationId))
    );
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('outbox', 'readwrite');
        const store = tx.objectStore('outbox');
        for (const id of ids) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // fallback already updated
    }
  },
};
