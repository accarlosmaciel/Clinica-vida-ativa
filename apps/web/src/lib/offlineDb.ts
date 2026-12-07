import type { OutboxMutation, Patient, QueueSnapshot, User } from '@vida-ativa/shared';

const DB_NAME = 'clinica-vida-ativa-offline';
const DB_VERSION = 1;

export interface StoredSession {
  token: string;
  user: User;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function kvDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('outbox', 'readonly');
      const req = tx.objectStore('outbox').getAll();
      req.onsuccess = () => {
        const items = (req.result as OutboxMutation[]) ?? [];
        items.sort((a, b) => a.clientTimestamp.localeCompare(b.clientTimestamp));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  },

  async enqueueOutbox(mutation: OutboxMutation): Promise<void> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async removeOutboxItems(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('outbox', 'readwrite');
      const store = tx.objectStore('outbox');
      for (const id of ids) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
