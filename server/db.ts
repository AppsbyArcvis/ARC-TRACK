import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { COLLECTIONS, emptyState } from "../shared/engine.ts";
import type { EngineState } from "../shared/engine.ts";
import { isFaceTokenExpired } from "../shared/model.ts";
import { isSupabaseStorageRef } from "./supabaseStorage.ts";

/**
 * SQLite persistence for the unified ARC-TRACK engine state.
 * Stores metadata in `meta`, typed collections in `records`, and proof photos in `photos`,
 * writing only changed/removed rows per transaction.
 */
let db: DatabaseSync | null = null;
let loadedDir = "";
let state: EngineState | null = null;
const savedRows = new Map<string, string>();
const savedPhotos = new Set<string>();
let savedMeta = "";

function resolveDataDir(): string {
  const envDir =
    process.env.ARC_TRACK_DATA_DIR?.trim() ||
    process.env.ARC_VISION_DATA_DIR?.trim() ||
    process.env.ARC_CORE_DATA_DIR?.trim();
  if (envDir) return envDir;
  try {
    if (fs.existsSync("/var/data")) {
      fs.accessSync("/var/data", fs.constants.W_OK);
      return "/var/data";
    }
  } catch {
    // fall back to local data directory
  }
  return path.resolve(process.cwd(), "data");
}

function open(): DatabaseSync {
  const dataDir = resolveDataDir();
  if (db && loadedDir === dataDir) return db;
  if (db && loadedDir !== dataDir) {
    try {
      db.close();
    } catch {
      // ignore close errors on re-open
    }
    db = null;
    state = null;
    savedRows.clear();
    savedPhotos.clear();
    savedMeta = "";
  }
  loadedDir = dataDir;
  fs.mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(path.join(dataDir, "arc-track.db"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA temp_store = MEMORY;");
  db.exec("PRAGMA cache_size = -8000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (collection, id)
    );
    CREATE INDEX IF NOT EXISTS idx_records_collection ON records(collection);
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  try {
    db.exec("ALTER TABLE photos ADD COLUMN expires_at TEXT;");
  } catch {
    // column already exists
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_photos_expires_at ON photos(expires_at);");
  return db;
}

function metaJson(s: EngineState) {
  return JSON.stringify({
    revision: s.revision || 0,
    settings: s.settings,
    ceo: s.ceo,
    ceoPinHash: s.ceoPinHash,
    ceoSalt: s.ceoSalt,
  });
}

/** Returns the in-memory engine state, loading it from SQLite on first use. */
export function getSqliteState(): EngineState {
  const conn = open();
  if (state) return state;
  const next = emptyState();
  const metaRow = conn.prepare("SELECT value FROM meta WHERE key = 'workspace'").get() as { value: string } | undefined;
  if (metaRow) {
    const meta = JSON.parse(metaRow.value);
    next.revision = Number(meta.revision ?? 0);
    next.settings = { ...next.settings, ...meta.settings };
    next.ceo = meta.ceo ?? null;
    next.ceoPinHash = meta.ceoPinHash ?? "";
    next.ceoSalt = meta.ceoSalt ?? "";
    savedMeta = metaRow.value;
  }
  const rows = conn.prepare("SELECT collection, id, data FROM records ORDER BY rowid ASC").all() as {
    collection: string;
    id: string;
    data: string;
  }[];
  for (const r of rows) {
    const list = (next as unknown as Record<string, unknown[]>)[r.collection];
    if (!Array.isArray(list)) continue;
    list.push(JSON.parse(r.data));
    savedRows.set(`${r.collection}\u0000${r.id}`, r.data);
  }
  next.visionNotes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const photos = conn.prepare("SELECT id, data, expires_at FROM photos").all() as {
    id: string;
    data: string;
    expires_at?: string | null;
  }[];
  for (const p of photos) {
    next.photos[p.id] = p.data;
    if (p.expires_at) next.photoExpiry[p.id] = p.expires_at;
    savedPhotos.add(p.id);
  }
  state = next;
  return state;
}

/** Returns an isolated clone of the state for safe mutation (avoiding partial state corruption on errors). */
export function cloneSqliteStateForMutation(): EngineState {
  const s = getSqliteState();
  return {
    revision: s.revision,
    settings: structuredClone(s.settings),
    ceoPinHash: s.ceoPinHash,
    ceoSalt: s.ceoSalt,
    ceo: structuredClone(s.ceo),
    coreWorkers: structuredClone(s.coreWorkers),
    coreAttendance: structuredClone(s.coreAttendance),
    coreJournals: structuredClone(s.coreJournals),
    coreRequests: structuredClone(s.coreRequests),
    visionPeople: structuredClone(s.visionPeople),
    visionAttendance: structuredClone(s.visionAttendance),
    visionOvertime: structuredClone(s.visionOvertime),
    visionFinance: structuredClone(s.visionFinance),
    visionNotes: structuredClone(s.visionNotes),
    visionCheckins: structuredClone(s.visionCheckins),
    visionReleases: structuredClone(s.visionReleases),
    visionBom: structuredClone(s.visionBom),
    visionReceipts: structuredClone(s.visionReceipts),
    sessions: structuredClone(s.sessions),
    photos: { ...s.photos },
    photoExpiry: { ...s.photoExpiry },
  };
}

export function getSqlitePhoto(id: string): { data: string; expiresAt?: string } | null {
  const s = getSqliteState();
  if (s.photos[id]) return { data: s.photos[id], expiresAt: s.photoExpiry[id] };
  const conn = open();
  const row = conn.prepare("SELECT data, expires_at FROM photos WHERE id = ?").get(id) as
    | { data: string; expires_at?: string | null }
    | undefined;
  return row?.data ? { data: row.data, expiresAt: row.expires_at ?? undefined } : null;
}

/** Updates a stored SQLite photo payload in-place (used by async Supabase Storage offload). */
export function updateSqlitePhotoData(id: string, ref: string): void {
  const conn = open();
  conn.prepare("UPDATE photos SET data = ? WHERE id = ?").run(ref, id);
  if (state && id in state.photos) {
    state.photos[id] = ref;
  }
}

/** Purges expired end-of-month face tokens and expired sessions from SQLite. */
export function purgeSqliteExpiredData(nowMs = Date.now()): {
  purgedFaceTokens: number;
  prunedSessions: number;
  deletedStorageRefs: string[];
  purgedIds: string[];
} {
  const s = getSqliteState();
  const conn = open();
  const deletedStorageRefs: string[] = [];
  const purgedIds: string[] = [];
  let prunedSessions = 0;

  conn.exec("BEGIN;");
  try {
    const delPhoto = conn.prepare("DELETE FROM photos WHERE id = ?");
    for (const [id, data] of Object.entries(s.photos)) {
      if (isFaceTokenExpired(id, s.photoExpiry[id], nowMs)) {
        if (isSupabaseStorageRef(data)) deletedStorageRefs.push(data);
        delPhoto.run(id);
        delete s.photos[id];
        delete s.photoExpiry[id];
        savedPhotos.delete(id);
        purgedIds.push(id);
      }
    }

    const delRec = conn.prepare("DELETE FROM records WHERE collection = 'sessions' AND id = ?");
    const activeSessions = [];
    for (const sess of s.sessions) {
      if (sess.expiresAt <= nowMs) {
        delRec.run(sess.id);
        savedRows.delete(`sessions\u0000${sess.id}`);
        prunedSessions++;
      } else {
        activeSessions.push(sess);
      }
    }
    s.sessions = activeSessions;
    conn.exec("COMMIT;");
  } catch (err) {
    conn.exec("ROLLBACK;");
    throw err;
  }

  return {
    purgedFaceTokens: purgedIds.length,
    prunedSessions,
    deletedStorageRefs,
    purgedIds,
  };
}

/** Atomically persists and promotes a mutated state to the SQLite singleton. */
export function commitSqliteState(s: EngineState): {
  deletedStorageRefs: string[];
  newPhotos: [string, string][];
  removedPhotoIds: string[];
} {
  const conn = open();
  const deletedStorageRefs: string[] = [];
  const newPhotos: [string, string][] = [];
  const removedPhotoIds: string[] = [];
  conn.exec("BEGIN;");
  try {
    const meta = metaJson(s);
    if (meta !== savedMeta) {
      conn
        .prepare("INSERT INTO meta (key, value) VALUES ('workspace', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(meta);
      savedMeta = meta;
    }
    const upsert = conn.prepare(
      "INSERT INTO records (collection, id, data) VALUES (?, ?, ?) ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = CURRENT_TIMESTAMP",
    );
    const remove = conn.prepare("DELETE FROM records WHERE collection = ? AND id = ?");
    const seen = new Set<string>();
    for (const c of COLLECTIONS) {
      for (const item of s[c] as { id: string }[]) {
        const key = `${c}\u0000${item.id}`;
        seen.add(key);
        const json = JSON.stringify(item);
        if (savedRows.get(key) !== json) {
          upsert.run(c, item.id, json);
          savedRows.set(key, json);
        }
      }
    }
    for (const key of [...savedRows.keys()]) {
      if (seen.has(key)) continue;
      const [c, id] = key.split("\u0000");
      remove.run(c, id);
      savedRows.delete(key);
    }
    const addPhoto = conn.prepare("INSERT OR IGNORE INTO photos (id, data, expires_at) VALUES (?, ?, ?)");
    for (const [id, data] of Object.entries(s.photos)) {
      if (savedPhotos.has(id)) continue;
      addPhoto.run(id, data, s.photoExpiry[id] ?? null);
      savedPhotos.add(id);
      if (data && !isSupabaseStorageRef(data)) newPhotos.push([id, data]);
    }
    const getPhotoData = conn.prepare("SELECT data FROM photos WHERE id = ?");
    const delPhoto = conn.prepare("DELETE FROM photos WHERE id = ?");
    for (const id of [...savedPhotos]) {
      if (id in s.photos) continue;
      const row = getPhotoData.get(id) as { data?: string } | undefined;
      if (row?.data && isSupabaseStorageRef(row.data)) {
        deletedStorageRefs.push(row.data);
      }
      delPhoto.run(id);
      savedPhotos.delete(id);
      removedPhotoIds.push(id);
    }
    conn.exec("COMMIT;");
    state = s;
    return { deletedStorageRefs, newPhotos, removedPhotoIds };
  } catch (err) {
    conn.exec("ROLLBACK;");
    throw err;
  }
}
