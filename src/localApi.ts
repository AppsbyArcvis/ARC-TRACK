import { HttpError, emptyState, handleEngine } from "../shared/engine";
import type { EngineCrypto, EngineState } from "../shared/engine";
import type { VaultSnapshot } from "./data";

/**
 * Browser fallback & self-healing vault mirror for static HTTPS hosting (GitHub Pages / Figma Make)
 * or ephemeral SQLite container disks: runs the shared ARC-TRACK engine against IndexedDB
 * using WebCrypto PBKDF2-SHA256 matching server/auth.ts byte-for-byte.
 */
const IDB_NAME = "arc-track-idb";
const IDB_STORE = "kv";
const STATE_KEY = "workspace-v1";
const MIRROR_KEY = "vault-mirror-v1";

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readState(): Promise<EngineState> {
  try {
    const db = await openIdb();
    return await new Promise((resolve) => {
      const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(STATE_KEY);
      req.onsuccess = () => resolve({ ...emptyState(), ...((req.result as EngineState) || {}) });
      req.onerror = () => resolve(emptyState());
    });
  } catch {
    const raw = localStorage.getItem(STATE_KEY);
    return raw ? { ...emptyState(), ...(JSON.parse(raw) as EngineState) } : emptyState();
  }
}

async function writeState(state: EngineState): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(state, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }
}

export async function readVaultMirror(): Promise<VaultSnapshot | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve) => {
      const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(MIRROR_KEY);
      req.onsuccess = () => resolve((req.result as VaultSnapshot) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    const raw = localStorage.getItem(MIRROR_KEY);
    return raw ? (JSON.parse(raw) as VaultSnapshot) : null;
  }
}

export async function saveVaultMirror(snapshot: VaultSnapshot): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(snapshot, MIRROR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(MIRROR_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore quota overflow
    }
  }
}

export async function clearVaultMirror(): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(MIRROR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.removeItem(MIRROR_KEY);
  }
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function pbkdf2Hex(secret: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100_000, hash: "SHA-256" },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

async function sha256Hex(secret: string, salt: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${secret}`))));
}

const browserCrypto: EngineCrypto = {
  hash: async (secret) => {
    const salt = randomHex(16);
    return { hash: `pbkdf2$${await pbkdf2Hex(secret, salt)}`, salt };
  },
  verify: async (secret, hash, salt) => {
    if (!hash || !salt) return false;
    if (hash.startsWith("pbkdf2$")) {
      return (await pbkdf2Hex(secret, salt)) === hash.slice(7);
    }
    if (hash.startsWith("sha256$") || hash.length === 64) {
      const expected = hash.startsWith("sha256$") ? hash.slice(7) : hash;
      return (await sha256Hex(secret, salt)) === expected;
    }
    return false;
  },
  token: () => randomHex(24),
  badge: () => randomHex(6).toUpperCase(),
};

let queue: Promise<unknown> = Promise.resolve();

export async function localApiFetch<T>(path: string, opts: RequestInit = {}, token: string | null): Promise<T> {
  const run = async () => {
    const state = await readState();
    const body = opts.body ? JSON.parse(String(opts.body)) : {};
    try {
      const res = await handleEngine(
        state,
        { method: (opts.method || "GET").toUpperCase(), path, body, token },
        browserCrypto,
        "device",
      );
      if (res.mutated) await writeState(state);
      return res.body as T;
    } catch (err) {
      if (err instanceof HttpError) throw new Error(err.message);
      throw err;
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}
