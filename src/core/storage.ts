export interface PageRecord {
  url: string;
  durations: Array<{ visit: number; time: number }>;
}

type StorageDriver = 'indexeddb' | 'localstorage' | 'memory';

const MEMORY_STORE = new Map<string, PageRecord>();
const LS_KEY_PREFIX = 'stt_';
const DB_NAME = 'ScreenTimeDB';
const STORE_NAME = 'screenTimes';

// ─── IndexedDB ────────────────────────────────────────────────────────────────

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'url' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = (event) =>
        reject((event.target as IDBOpenDBRequest).error);
    });
  }
  return dbPromise;
}

function idbTransaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], mode);
        const store = tx.objectStore(STORE_NAME);
        const req = operation(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = (event) =>
          reject((event.target as IDBRequest).error);
      })
  );
}

const idb = {
  get: (url: string) =>
    idbTransaction<PageRecord | undefined>('readonly', (s) => s.get(url)),

  put: (data: PageRecord) =>
    idbTransaction<IDBValidKey>('readwrite', (s) => s.put(data)),

  getAll: () =>
    idbTransaction<PageRecord[]>('readonly', (s) => s.getAll()),

  clear: (): Promise<void> =>
    new Promise((resolve, reject) => {
      dbPromise = null;
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = (event) =>
        reject((event.target as IDBRequest).error);
    }),
};

// ─── localStorage ─────────────────────────────────────────────────────────────

const ls = {
  get: (url: string): Promise<PageRecord | undefined> => {
    try {
      const raw = localStorage.getItem(LS_KEY_PREFIX + url);
      return Promise.resolve(raw ? (JSON.parse(raw) as PageRecord) : undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  },

  put: (data: PageRecord): Promise<void> => {
    try {
      localStorage.setItem(LS_KEY_PREFIX + data.url, JSON.stringify(data));
    } catch {
      // cuota excedida — ignorar silenciosamente
    }
    return Promise.resolve();
  },

  getAll: (): Promise<PageRecord[]> => {
    const results: PageRecord[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(LS_KEY_PREFIX)) {
          const raw = localStorage.getItem(key);
          if (raw) results.push(JSON.parse(raw) as PageRecord);
        }
      }
    } catch {
      // ignorar
    }
    return Promise.resolve(results);
  },

  clear: (): Promise<void> => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(LS_KEY_PREFIX)) keys.push(key);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignorar
    }
    return Promise.resolve();
  },
};

// ─── in-memory ────────────────────────────────────────────────────────────────

const mem = {
  get: (url: string): Promise<PageRecord | undefined> =>
    Promise.resolve(MEMORY_STORE.get(url)),

  put: (data: PageRecord): Promise<void> => {
    MEMORY_STORE.set(data.url, data);
    return Promise.resolve();
  },

  getAll: (): Promise<PageRecord[]> =>
    Promise.resolve(Array.from(MEMORY_STORE.values())),

  clear: (): Promise<void> => {
    MEMORY_STORE.clear();
    return Promise.resolve();
  },
};

// ─── Detección de driver ──────────────────────────────────────────────────────

function detectDriver(): StorageDriver {
  if (typeof window === 'undefined') return 'memory';
  if (typeof indexedDB !== 'undefined') return 'indexeddb';
  try {
    localStorage.setItem('__stt_test__', '1');
    localStorage.removeItem('__stt_test__');
    return 'localstorage';
  } catch {
    return 'memory';
  }
}

// ─── API pública de storage ───────────────────────────────────────────────────

function getDriver() {
  const d = detectDriver();
  if (d === 'indexeddb') return idb;
  if (d === 'localstorage') return ls;
  return mem;
}

export const storage = {
  get: (url: string) => getDriver().get(url),
  put: (data: PageRecord) => getDriver().put(data),
  getAll: () => getDriver().getAll(),
  clear: () => getDriver().clear(),
  driver: (): StorageDriver => detectDriver(),
};
