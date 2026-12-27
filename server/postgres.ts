import pg from "pg";
import { emptyState, findSession, isPhotoAllowedForSession } from "../shared/engine.ts";
import type { EngineState, StoredSession } from "../shared/engine.ts";
import type {
  CeoProfile,
  CoreAttendance,
  CoreJournal,
  CoreRequest,
  CoreWorker,
  StoredVisionPerson,
  VisionAttendance,
  VisionBomItem,
  VisionFinanceRequest,
  VisionOvertime,
  VisionPayrollRelease,
  VisionReceipt,
  VisionSiteCheckin,
  VisionSiteNote,
} from "../shared/model.ts";
import { isFaceTokenExpired, parseFaceTokenExpiryMs } from "../shared/model.ts";
import {
  invalidateCachedPhotos,
  invalidatePgStateCache,
  pgStateCache,
  photoLruCache,
} from "./cache.ts";
import {
  downloadPhotoFromSupabase,
  isSupabaseStorageRef,
} from "./supabaseStorage.ts";

export const PG_PHOTO_SENTINEL = "__PG_PHOTO__";
const PG_MUTATION_LOCK_KEY = 4172026;

let activePool: pg.Pool | null = null;
let initPromise: Promise<pg.Pool> | null = null;

function resolveDatabaseUrl(): string {
  const raw =
    process.env.DATABASE_URL ||
    process.env.EXTERNAL_DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.SUPABASE_DB_URL ||
    "";
  return raw.trim().replace(/^['"]+|['"]+$/g, "").trim();
}

function extractHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "";
  }
}

export function isSupabaseDatabase(rawUrl = resolveDatabaseUrl()): boolean {
  const hostname = extractHostname(rawUrl);
  return /(^|\.)supabase\.(co|com)$/i.test(hostname);
}

export function formatPgConnectionError(hostname: string, message: string): string | null {
  const isInternalRenderHost =
    /^dpg-[a-z0-9-]+$/i.test(hostname) || /ENOTFOUND\s+dpg-[a-z0-9-]+(?:\s|$)/i.test(message);
  if (isInternalRenderHost) {
    const hostLabel = hostname || (/ENOTFOUND\s+(dpg-[a-z0-9-]+)/i.exec(msgHost(message))?.[1] ?? "dpg-...");
    return `Render Internal Database URL (${hostLabel}) only works inside the same Render account. Copy the External Database URL (ending in .postgres.render.com) from Render → PostgreSQL → Connect → External and set it as DATABASE_URL.`;
  }

  const isDirectSupabaseIpv6 =
    /^db\.[a-z0-9-]+\.supabase\.co$/i.test(hostname) ||
    (/supabase\.co/i.test(message) && /ENETUNREACH|EAI_AGAIN|ETIMEDOUT/i.test(message));
  if (isDirectSupabaseIpv6) {
    return `Direct Supabase host (${hostname || "db.<ref>.supabase.co"}) uses IPv6-only on standard plans, which IPv4 hosts like Render/Railway cannot reach on port 5432. Open Supabase Dashboard → Connect → Session Pooler (or Transaction Pooler, ending in .pooler.supabase.com) and set that URL as DATABASE_URL.`;
  }

  return null;
}

function msgHost(m: string): string {
  return m;
}

function buildCleanConnectionString(rawUrl: string): { connectionString: string; sslMode: string | null } {
  try {
    const parsed = new URL(rawUrl);
    const sslMode = parsed.searchParams.get("sslmode");
    // Strip sslmode so node-postgres does not override ssl: { rejectUnauthorized: false }
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("sslrootcert");
    return { connectionString: parsed.toString(), sslMode };
  } catch {
    return { connectionString: rawUrl, sslMode: null };
  }
}

function createPool(connectionString: string, ssl: pg.PoolConfig["ssl"]): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    ssl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });
  pool.on("error", (err) => {
    console.warn("[ARC-TRACK] PostgreSQL idle client error (auto-recovering):", err.message);
  });
  return pool;
}

export function isPostgresConfigured(): boolean {
  return Boolean(resolveDatabaseUrl());
}

export async function getPgPool(): Promise<pg.Pool> {
  if (activePool) return activePool;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const rawUrl = resolveDatabaseUrl();
    if (!rawUrl) {
      initPromise = null;
      throw new Error("DATABASE_URL is not set");
    }

    const hostname = extractHostname(rawUrl);
    const { connectionString, sslMode } = buildCleanConnectionString(rawUrl);
    const isExplicitNoSsl = sslMode === "disable" || /@(localhost|127\.0\.0\.1)(:|\/|$)/i.test(rawUrl);

    let pool = createPool(connectionString, isExplicitNoSsl ? false : { rejectUnauthorized: false });

    try {
      try {
        await pool.query("SELECT 1");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!isExplicitNoSsl && /does not support SSL|SSL off/i.test(msg)) {
          await pool.end().catch(() => {});
          pool = createPool(connectionString, false);
          await pool.query("SELECT 1");
        } else {
          throw err;
        }
      }

      await initPgSchema(pool);
      activePool = pool;
      console.log(
        isSupabaseDatabase(rawUrl)
          ? "[ARC-TRACK] Connected to Supabase PostgreSQL database"
          : "[ARC-TRACK] Connected to PostgreSQL relational database",
      );
      return pool;
    } catch (err) {
      initPromise = null;
      await pool.end().catch(() => {});
      const msg = err instanceof Error ? err.message : String(err);
      const formatted = formatPgConnectionError(hostname, msg);
      if (formatted) throw new Error(formatted);
      throw err;
    }
  })();

  return initPromise;
}

async function initPgSchema(pool: pg.Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS at_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      initialized BOOLEAN NOT NULL DEFAULT FALSE,
      revision BIGINT NOT NULL DEFAULT 0,
      settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      ceo_json JSONB,
      ceo_pin_hash TEXT NOT NULL DEFAULT '',
      ceo_salt TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    INSERT INTO at_settings (id, initialized)
    VALUES (1, FALSE)
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS at_core_workers (
      id TEXT PRIMARY KEY,
      employee_no TEXT NOT NULL,
      role TEXT NOT NULL,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_at_core_workers_emp ON at_core_workers(employee_no);

    CREATE TABLE IF NOT EXISTS at_core_attendance (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      date TEXT NOT NULL,
      data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_at_core_att_worker_date ON at_core_attendance(worker_id, date);

    CREATE TABLE IF NOT EXISTS at_core_journals (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      date TEXT NOT NULL,
      data JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS at_core_requests (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      data JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS at_vision_people (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      employee_no TEXT NOT NULL,
      supervisor_id TEXT,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_at_vision_people_kind ON at_vision_people(kind);
    CREATE INDEX IF NOT EXISTS idx_at_vision_people_sup ON at_vision_people(supervisor_id);

    CREATE TABLE IF NOT EXISTS at_vision_attendance (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      date TEXT NOT NULL,
      data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_at_vision_att_worker_date ON at_vision_attendance(worker_id, date);

    CREATE TABLE IF NOT EXISTS at_vision_overtime (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      data JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS at_vision_finance (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      data JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS at_vision_notes (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT '',
      data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_at_vision_notes_created ON at_vision_notes(created_at DESC);

    CREATE TABLE IF NOT EXISTS at_vision_checkins (
      id TEXT PRIMARY KEY,
      supervisor_id TEXT NOT NULL,
      date TEXT NOT NULL,
      data JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS at_vision_releases (
      id TEXT PRIMARY KEY,
      week_end TEXT NOT NULL,
      data JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS at_vision_bom (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_at_vision_bom_site ON at_vision_bom(site_id);

    CREATE TABLE IF NOT EXISTS at_vision_receipts (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT '',
      data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_at_vision_receipts_site ON at_vision_receipts(site_id);
    CREATE INDEX IF NOT EXISTS idx_at_vision_receipts_site_date ON at_vision_receipts(site_id, date DESC);

    CREATE TABLE IF NOT EXISTS at_sessions (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      person_id TEXT NOT NULL,
      expires_at BIGINT NOT NULL,
      data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_at_sessions_expires_at ON at_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS at_photos (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE at_photos ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_at_photos_expires_at ON at_photos(expires_at) WHERE expires_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_at_core_requests_status ON at_core_requests(status);
    CREATE INDEX IF NOT EXISTS idx_at_vision_overtime_status ON at_vision_overtime(status);
    CREATE INDEX IF NOT EXISTS idx_at_vision_finance_status ON at_vision_finance(status);
    CREATE INDEX IF NOT EXISTS idx_at_vision_checkins_sup_date ON at_vision_checkins(supervisor_id, date);

    ALTER TABLE at_settings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_core_workers ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_core_attendance ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_core_journals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_core_requests ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_people ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_attendance ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_overtime ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_finance ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_notes ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_checkins ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_releases ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_bom ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_vision_receipts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_sessions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE at_photos ENABLE ROW LEVEL SECURITY;

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE
          at_settings, at_core_workers, at_core_attendance, at_core_journals, at_core_requests,
          at_vision_people, at_vision_attendance, at_vision_overtime, at_vision_finance,
          at_vision_notes, at_vision_checkins, at_vision_releases, at_vision_bom, at_vision_receipts,
          at_sessions, at_photos
        FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE
          at_settings, at_core_workers, at_core_attendance, at_core_journals, at_core_requests,
          at_vision_people, at_vision_attendance, at_vision_overtime, at_vision_finance,
          at_vision_notes, at_vision_checkins, at_vision_releases, at_vision_bom, at_vision_receipts,
          at_sessions, at_photos
        FROM authenticated;
      END IF;
    END $$;
  `);
}

function parseJsonRow<T>(val: unknown): T {
  return (typeof val === "string" ? JSON.parse(val) : val) as T;
}

type Queryable = pg.Pool | pg.PoolClient;

export async function pgLoadState(includePhotos = false, client?: Queryable): Promise<EngineState> {
  const q = client ?? (await getPgPool());
  const next = emptyState();

  const [
    settingsRes,
    cwRes,
    caRes,
    cjRes,
    crRes,
    vpRes,
    vaRes,
    voRes,
    vfRes,
    vnRes,
    vcRes,
    vrRes,
    vbRes,
    vrcRes,
    sessRes,
    photosRes,
  ] = await Promise.all([
    q.query("SELECT initialized, revision, settings_json, ceo_json, ceo_pin_hash, ceo_salt FROM at_settings WHERE id = 1"),
    q.query("SELECT data FROM at_core_workers ORDER BY id ASC"),
    q.query("SELECT data FROM at_core_attendance"),
    q.query("SELECT data FROM at_core_journals"),
    q.query("SELECT data FROM at_core_requests"),
    q.query("SELECT data FROM at_vision_people ORDER BY id ASC"),
    q.query("SELECT data FROM at_vision_attendance"),
    q.query("SELECT data FROM at_vision_overtime"),
    q.query("SELECT data FROM at_vision_finance"),
    q.query("SELECT data FROM at_vision_notes ORDER BY created_at DESC"),
    q.query("SELECT data FROM at_vision_checkins"),
    q.query("SELECT data FROM at_vision_releases"),
    q.query("SELECT data FROM at_vision_bom ORDER BY id ASC"),
    q.query("SELECT data FROM at_vision_receipts ORDER BY created_at DESC"),
    q.query("SELECT data FROM at_sessions"),
    includePhotos
      ? q.query("SELECT id, data, expires_at FROM at_photos")
      : q.query("SELECT id, expires_at FROM at_photos"),
  ]);

  const meta = settingsRes.rows[0];
  if (meta) {
    const parsedSettings = parseJsonRow<Partial<EngineState["settings"]>>(meta.settings_json || {});
    next.revision = Number(meta.revision ?? 0);
    next.settings = {
      ...next.settings,
      ...parsedSettings,
      initialized: Boolean(meta.initialized),
    };
    next.ceo = meta.ceo_json ? parseJsonRow<CeoProfile>(meta.ceo_json) : null;
    next.ceoPinHash = String(meta.ceo_pin_hash ?? "");
    next.ceoSalt = String(meta.ceo_salt ?? "");
  }

  next.coreWorkers = cwRes.rows.map((r) => parseJsonRow<CoreWorker>(r.data));
  next.coreAttendance = caRes.rows.map((r) => parseJsonRow<CoreAttendance>(r.data));
  next.coreJournals = cjRes.rows.map((r) => parseJsonRow<CoreJournal>(r.data));
  next.coreRequests = crRes.rows.map((r) => parseJsonRow<CoreRequest>(r.data));

  next.visionPeople = vpRes.rows.map((r) => parseJsonRow<StoredVisionPerson>(r.data));
  next.visionAttendance = vaRes.rows.map((r) => parseJsonRow<VisionAttendance>(r.data));
  next.visionOvertime = voRes.rows.map((r) => parseJsonRow<VisionOvertime>(r.data));
  next.visionFinance = vfRes.rows.map((r) => parseJsonRow<VisionFinanceRequest>(r.data));
  next.visionNotes = vnRes.rows
    .map((r) => parseJsonRow<VisionSiteNote>(r.data))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  next.visionCheckins = vcRes.rows.map((r) => parseJsonRow<VisionSiteCheckin>(r.data));
  next.visionReleases = vrRes.rows.map((r) => parseJsonRow<VisionPayrollRelease>(r.data));
  next.visionBom = vbRes.rows.map((r) => parseJsonRow<VisionBomItem>(r.data));
  next.visionReceipts = vrcRes.rows
    .map((r) => parseJsonRow<VisionReceipt>(r.data))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  next.sessions = sessRes.rows.map((r) => parseJsonRow<StoredSession>(r.data));

  const storageRefsToHydrate: [string, string][] = [];
  for (const row of photosRes.rows) {
    const id = String(row.id);
    if (row.expires_at) {
      next.photoExpiry[id] = new Date(row.expires_at).toISOString();
    }
    if (!includePhotos) {
      next.photos[id] = PG_PHOTO_SENTINEL;
    } else {
      const raw = String(row.data);
      if (isSupabaseStorageRef(raw)) {
        storageRefsToHydrate.push([id, raw]);
      } else {
        next.photos[id] = raw;
      }
    }
  }

  for (let i = 0; i < storageRefsToHydrate.length; i += 8) {
    const batch = storageRefsToHydrate.slice(i, i + 8);
    await Promise.all(
      batch.map(async ([id, ref]) => {
        try {
          const dataUrl = await downloadPhotoFromSupabase(ref);
          if (dataUrl) next.photos[id] = dataUrl;
        } catch (err) {
          console.warn(`[ARC-TRACK] Failed to hydrate photo ${id}:`, err instanceof Error ? err.message : String(err));
        }
      }),
    );
  }

  return next;
}

/** Loads read-only PostgreSQL state through the bounded 15s single-flight cache. */
export async function pgLoadStateCached(): Promise<EngineState> {
  return pgStateCache.getOrLoad(
    "pg:state",
    () => pgLoadState(false),
    (s) => Math.max(4096, (s.coreWorkers.length + s.visionPeople.length + s.coreAttendance.length + s.visionAttendance.length + s.visionBom.length + s.visionReceipts.length) * 512),
  );
}

export async function pgGetAuthorizedPhoto(
  id: string,
  token: string | null,
): Promise<{ status: number; data?: string; expiresAt?: string; expired?: boolean; error?: string }> {
  if (!token) return { status: 401, error: "Your session expired. Sign in again." };
  const state = await pgLoadStateCached();
  const session = findSession(state, token);
  if (!session) return { status: 401, error: "Your session expired. Sign in again." };
  if (!isPhotoAllowedForSession(state, session, id)) {
    return { status: 403, error: "You do not have access to this verification photo" };
  }
  if (isFaceTokenExpired(id, state.photoExpiry[id])) {
    photoLruCache.delete(id);
    return { status: 410, expired: true, error: "Face verification token expired at end of month" };
  }

  const cached = photoLruCache.get(id);
  if (cached) {
    if (isFaceTokenExpired(id, cached.expiresAt)) {
      photoLruCache.delete(id);
      return { status: 410, expired: true, error: "Face verification token expired at end of month" };
    }
    return { status: 200, data: cached.data, expiresAt: cached.expiresAt };
  }

  const pool = await getPgPool();
  const res = await pool.query("SELECT data, expires_at FROM at_photos WHERE id = $1 LIMIT 1", [id]);
  if (res.rows.length === 0) return { status: 404, error: "Photo not found" };
  const expiresAt = res.rows[0].expires_at ? new Date(res.rows[0].expires_at).toISOString() : state.photoExpiry[id];
  if (isFaceTokenExpired(id, expiresAt)) {
    return { status: 410, expired: true, error: "Face verification token expired at end of month" };
  }
  const raw = String(res.rows[0].data);
  if (isSupabaseStorageRef(raw)) {
    const downloaded = await downloadPhotoFromSupabase(raw);
    if (!downloaded) return { status: 404, error: "Photo not found" };
    photoLruCache.set(id, { data: downloaded, expiresAt }, downloaded.length);
    return { status: 200, data: downloaded, expiresAt };
  }
  const inlineData = String(raw);
  photoLruCache.set(id, { data: inlineData, expiresAt }, inlineData.length);
  return { status: 200, data: inlineData, expiresAt };
}

export type PgStateFingerprints = Record<string, string>;

/** Captures lightweight JSON fingerprints per collection before a mutation so pgPersistState skips untouched tables. */
export function snapshotPgStateFingerprints(state: EngineState): PgStateFingerprints {
  return {
    coreWorkers: JSON.stringify(state.coreWorkers),
    coreAttendance: JSON.stringify(state.coreAttendance),
    coreJournals: JSON.stringify(state.coreJournals),
    coreRequests: JSON.stringify(state.coreRequests),
    visionPeople: JSON.stringify(state.visionPeople),
    visionAttendance: JSON.stringify(state.visionAttendance),
    visionOvertime: JSON.stringify(state.visionOvertime),
    visionFinance: JSON.stringify(state.visionFinance),
    visionNotes: JSON.stringify(state.visionNotes),
    visionCheckins: JSON.stringify(state.visionCheckins),
    visionReleases: JSON.stringify(state.visionReleases),
    visionBom: JSON.stringify(state.visionBom),
    visionReceipts: JSON.stringify(state.visionReceipts),
    sessions: JSON.stringify(state.sessions),
    photos: JSON.stringify(Object.keys(state.photos).sort()),
  };
}

export async function pgPersistState(
  client: pg.PoolClient,
  state: EngineState,
  before?: PgStateFingerprints,
): Promise<{ deletedStorageRefs: string[]; pendingPhotoUploads: [string, string][]; removedPhotoIds: string[] }> {
  const after = before ? snapshotPgStateFingerprints(state) : null;
  const isDirty = (key: string) => !before || !after || before[key] !== after[key];

  await client.query(
    `INSERT INTO at_settings (id, initialized, revision, settings_json, ceo_json, ceo_pin_hash, ceo_salt, updated_at)
     VALUES (1, $1, $2, $3::jsonb, $4::jsonb, $5, $6, NOW())
     ON CONFLICT (id) DO UPDATE SET
       initialized = EXCLUDED.initialized,
       revision = EXCLUDED.revision,
       settings_json = EXCLUDED.settings_json,
       ceo_json = EXCLUDED.ceo_json,
       ceo_pin_hash = EXCLUDED.ceo_pin_hash,
       ceo_salt = EXCLUDED.ceo_salt,
       updated_at = NOW()`,
    [
      Boolean(state.settings.initialized),
      Number(state.revision || 0),
      JSON.stringify(state.settings),
      state.ceo ? JSON.stringify(state.ceo) : null,
      state.ceoPinHash || "",
      state.ceoSalt || "",
    ],
  );

  const pruneMissing = async (table: string, ids: string[]) => {
    if (ids.length === 0) {
      await client.query(`DELETE FROM ${table}`);
    } else {
      await client.query(`DELETE FROM ${table} WHERE NOT (id = ANY($1::text[]))`, [ids]);
    }
  };

  if (isDirty("coreWorkers")) {
    await pruneMissing("at_core_workers", state.coreWorkers.map((w) => w.id));
  if (state.coreWorkers.length > 0) {
    await client.query(
      `INSERT INTO at_core_workers (id, employee_no, role, data, updated_at)
       SELECT u.id, u.employee_no, u.role, u.data::jsonb, NOW()
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[]) AS u(id, employee_no, role, data)
       ON CONFLICT (id) DO UPDATE SET
         employee_no = EXCLUDED.employee_no,
         role = EXCLUDED.role,
         data = EXCLUDED.data,
         updated_at = NOW()`,
      [
        state.coreWorkers.map((w) => w.id),
        state.coreWorkers.map((w) => w.employeeNo),
        state.coreWorkers.map((w) => w.role),
        state.coreWorkers.map((w) => JSON.stringify(w)),
      ],
    );
  }

  }

  if (isDirty("coreAttendance")) {
  await pruneMissing("at_core_attendance", state.coreAttendance.map((a) => a.id));
  if (state.coreAttendance.length > 0) {
    await client.query(
      `INSERT INTO at_core_attendance (id, worker_id, date, data)
       SELECT u.id, u.worker_id, u.date, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[]) AS u(id, worker_id, date, data)
       ON CONFLICT (id) DO UPDATE SET
         worker_id = EXCLUDED.worker_id,
         date = EXCLUDED.date,
         data = EXCLUDED.data`,
      [
        state.coreAttendance.map((a) => a.id),
        state.coreAttendance.map((a) => a.workerId),
        state.coreAttendance.map((a) => a.date),
        state.coreAttendance.map((a) => JSON.stringify(a)),
      ],
    );
  }

  }

  if (isDirty("coreJournals")) {
  await pruneMissing("at_core_journals", state.coreJournals.map((j) => j.id));
  if (state.coreJournals.length > 0) {
    await client.query(
      `INSERT INTO at_core_journals (id, worker_id, date, data)
       SELECT u.id, u.worker_id, u.date, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[]) AS u(id, worker_id, date, data)
       ON CONFLICT (id) DO UPDATE SET
         worker_id = EXCLUDED.worker_id,
         date = EXCLUDED.date,
         data = EXCLUDED.data`,
      [
        state.coreJournals.map((j) => j.id),
        state.coreJournals.map((j) => j.workerId),
        state.coreJournals.map((j) => j.date),
        state.coreJournals.map((j) => JSON.stringify(j)),
      ],
    );
  }

  }

  if (isDirty("coreRequests")) {
  await pruneMissing("at_core_requests", state.coreRequests.map((r) => r.id));
  if (state.coreRequests.length > 0) {
    await client.query(
      `INSERT INTO at_core_requests (id, worker_id, kind, status, data)
       SELECT u.id, u.worker_id, u.kind, u.status, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, worker_id, kind, status, data)
       ON CONFLICT (id) DO UPDATE SET
         worker_id = EXCLUDED.worker_id,
         kind = EXCLUDED.kind,
         status = EXCLUDED.status,
         data = EXCLUDED.data`,
      [
        state.coreRequests.map((r) => r.id),
        state.coreRequests.map((r) => r.workerId),
        state.coreRequests.map((r) => r.kind),
        state.coreRequests.map((r) => r.status),
        state.coreRequests.map((r) => JSON.stringify(r)),
      ],
    );
  }

  }

  if (isDirty("visionPeople")) {
  await pruneMissing("at_vision_people", state.visionPeople.map((p) => p.id));
  if (state.visionPeople.length > 0) {
    await client.query(
      `INSERT INTO at_vision_people (id, kind, employee_no, supervisor_id, data, updated_at)
       SELECT u.id, u.kind, u.employee_no, u.supervisor_id, u.data::jsonb, NOW()
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, kind, employee_no, supervisor_id, data)
       ON CONFLICT (id) DO UPDATE SET
         kind = EXCLUDED.kind,
         employee_no = EXCLUDED.employee_no,
         supervisor_id = EXCLUDED.supervisor_id,
         data = EXCLUDED.data,
         updated_at = NOW()`,
      [
        state.visionPeople.map((p) => p.id),
        state.visionPeople.map((p) => p.kind),
        state.visionPeople.map((p) => p.employeeNo),
        state.visionPeople.map((p) => p.supervisorId ?? null),
        state.visionPeople.map((p) => JSON.stringify(p)),
      ],
    );
  }

  }

  if (isDirty("visionAttendance")) {
  await pruneMissing("at_vision_attendance", state.visionAttendance.map((a) => a.id));
  if (state.visionAttendance.length > 0) {
    await client.query(
      `INSERT INTO at_vision_attendance (id, worker_id, date, data)
       SELECT u.id, u.worker_id, u.date, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[]) AS u(id, worker_id, date, data)
       ON CONFLICT (id) DO UPDATE SET
         worker_id = EXCLUDED.worker_id,
         date = EXCLUDED.date,
         data = EXCLUDED.data`,
      [
        state.visionAttendance.map((a) => a.id),
        state.visionAttendance.map((a) => a.workerId),
        state.visionAttendance.map((a) => a.date),
        state.visionAttendance.map((a) => JSON.stringify(a)),
      ],
    );
  }

  }

  if (isDirty("visionOvertime")) {
  await pruneMissing("at_vision_overtime", state.visionOvertime.map((o) => o.id));
  if (state.visionOvertime.length > 0) {
    await client.query(
      `INSERT INTO at_vision_overtime (id, worker_id, date, status, data)
       SELECT u.id, u.worker_id, u.date, u.status, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, worker_id, date, status, data)
       ON CONFLICT (id) DO UPDATE SET
         worker_id = EXCLUDED.worker_id,
         date = EXCLUDED.date,
         status = EXCLUDED.status,
         data = EXCLUDED.data`,
      [
        state.visionOvertime.map((o) => o.id),
        state.visionOvertime.map((o) => o.workerId),
        state.visionOvertime.map((o) => o.date),
        state.visionOvertime.map((o) => o.status),
        state.visionOvertime.map((o) => JSON.stringify(o)),
      ],
    );
  }

  }

  if (isDirty("visionFinance")) {
  await pruneMissing("at_vision_finance", state.visionFinance.map((f) => f.id));
  if (state.visionFinance.length > 0) {
    await client.query(
      `INSERT INTO at_vision_finance (id, worker_id, kind, status, data)
       SELECT u.id, u.worker_id, u.kind, u.status, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, worker_id, kind, status, data)
       ON CONFLICT (id) DO UPDATE SET
         worker_id = EXCLUDED.worker_id,
         kind = EXCLUDED.kind,
         status = EXCLUDED.status,
         data = EXCLUDED.data`,
      [
        state.visionFinance.map((f) => f.id),
        state.visionFinance.map((f) => f.workerId),
        state.visionFinance.map((f) => f.kind),
        state.visionFinance.map((f) => f.status),
        state.visionFinance.map((f) => JSON.stringify(f)),
      ],
    );
  }

  }

  if (isDirty("visionNotes")) {
  await pruneMissing("at_vision_notes", state.visionNotes.map((n) => n.id));
  if (state.visionNotes.length > 0) {
    await client.query(
      `INSERT INTO at_vision_notes (id, author_id, date, created_at, data)
       SELECT u.id, u.author_id, u.date, u.created_at, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, author_id, date, created_at, data)
       ON CONFLICT (id) DO UPDATE SET
         author_id = EXCLUDED.author_id,
         date = EXCLUDED.date,
         created_at = EXCLUDED.created_at,
         data = EXCLUDED.data`,
      [
        state.visionNotes.map((n) => n.id),
        state.visionNotes.map((n) => n.authorId),
        state.visionNotes.map((n) => n.date),
        state.visionNotes.map((n) => n.createdAt),
        state.visionNotes.map((n) => JSON.stringify(n)),
      ],
    );
  }

  }

  if (isDirty("visionCheckins")) {
  await pruneMissing("at_vision_checkins", state.visionCheckins.map((c) => c.id));
  if (state.visionCheckins.length > 0) {
    await client.query(
      `INSERT INTO at_vision_checkins (id, supervisor_id, date, data)
       SELECT u.id, u.supervisor_id, u.date, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[]) AS u(id, supervisor_id, date, data)
       ON CONFLICT (id) DO UPDATE SET
         supervisor_id = EXCLUDED.supervisor_id,
         date = EXCLUDED.date,
         data = EXCLUDED.data`,
      [
        state.visionCheckins.map((c) => c.id),
        state.visionCheckins.map((c) => c.supervisorId),
        state.visionCheckins.map((c) => c.date),
        state.visionCheckins.map((c) => JSON.stringify(c)),
      ],
    );
  }

  }

  if (isDirty("visionReleases")) {
  await pruneMissing("at_vision_releases", state.visionReleases.map((r) => r.id));
  if (state.visionReleases.length > 0) {
    await client.query(
      `INSERT INTO at_vision_releases (id, week_end, data)
       SELECT u.id, u.week_end, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[]) AS u(id, week_end, data)
       ON CONFLICT (id) DO UPDATE SET
         week_end = EXCLUDED.week_end,
         data = EXCLUDED.data`,
      [
        state.visionReleases.map((r) => r.id),
        state.visionReleases.map((r) => r.weekEnd),
        state.visionReleases.map((r) => JSON.stringify(r)),
      ],
    );
  }

  }

  if (isDirty("visionBom")) {
  await pruneMissing("at_vision_bom", state.visionBom.map((b) => b.id));
  if (state.visionBom.length > 0) {
    await client.query(
      `INSERT INTO at_vision_bom (id, site_id, data, updated_at)
       SELECT u.id, u.site_id, u.data::jsonb, NOW()
       FROM UNNEST($1::text[], $2::text[], $3::text[]) AS u(id, site_id, data)
       ON CONFLICT (id) DO UPDATE SET
         site_id = EXCLUDED.site_id,
         data = EXCLUDED.data,
         updated_at = NOW()`,
      [
        state.visionBom.map((b) => b.id),
        state.visionBom.map((b) => b.siteId),
        state.visionBom.map((b) => JSON.stringify(b)),
      ],
    );
  }

  }

  if (isDirty("visionReceipts")) {
  await pruneMissing("at_vision_receipts", state.visionReceipts.map((r) => r.id));
  if (state.visionReceipts.length > 0) {
    await client.query(
      `INSERT INTO at_vision_receipts (id, site_id, date, created_at, data)
       SELECT u.id, u.site_id, u.date, u.created_at, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, site_id, date, created_at, data)
       ON CONFLICT (id) DO UPDATE SET
         site_id = EXCLUDED.site_id,
         date = EXCLUDED.date,
         created_at = EXCLUDED.created_at,
         data = EXCLUDED.data`,
      [
        state.visionReceipts.map((r) => r.id),
        state.visionReceipts.map((r) => r.siteId),
        state.visionReceipts.map((r) => r.date),
        state.visionReceipts.map((r) => r.createdAt),
        state.visionReceipts.map((r) => JSON.stringify(r)),
      ],
    );
  }

  }

  if (isDirty("sessions")) {
  await pruneMissing("at_sessions", state.sessions.map((s) => s.id));
  if (state.sessions.length > 0) {
    await client.query(
      `INSERT INTO at_sessions (id, kind, person_id, expires_at, data)
       SELECT u.id, u.kind, u.person_id, u.expires_at, u.data::jsonb
       FROM UNNEST($1::text[], $2::text[], $3::text[], $4::bigint[], $5::text[]) AS u(id, kind, person_id, expires_at, data)
       ON CONFLICT (id) DO UPDATE SET
         kind = EXCLUDED.kind,
         person_id = EXCLUDED.person_id,
         expires_at = EXCLUDED.expires_at,
         data = EXCLUDED.data`,
      [
        state.sessions.map((s) => s.id),
        state.sessions.map((s) => s.kind),
        state.sessions.map((s) => s.personId),
        state.sessions.map((s) => s.expiresAt),
        state.sessions.map((s) => JSON.stringify(s)),
      ],
    );
  }

  }

  const deletedStorageRefs: string[] = [];
  const removedPhotoIds: string[] = [];
  const photoIds = Object.keys(state.photos);
  const prunedRes =
    photoIds.length === 0
      ? await client.query<{ id: string; data: string }>("DELETE FROM at_photos RETURNING id, data")
      : await client.query<{ id: string; data: string }>("DELETE FROM at_photos WHERE NOT (id = ANY($1::text[])) RETURNING id, data", [photoIds]);
  for (const row of prunedRes.rows) {
    removedPhotoIds.push(String(row.id));
    if (isSupabaseStorageRef(row.data)) deletedStorageRefs.push(String(row.data));
  }

  const newPhotos = Object.entries(state.photos).filter(([, data]) => Boolean(data && data !== PG_PHOTO_SENTINEL));
  const pendingPhotoUploads: [string, string][] = [];

  for (let i = 0; i < newPhotos.length; i += 10) {
    const chunk = newPhotos.slice(i, i + 10);
    await client.query(
      `INSERT INTO at_photos (id, data, expires_at)
       SELECT u.id, u.data, u.expires_at::timestamptz
       FROM UNNEST($1::text[], $2::text[], $3::text[]) AS u(id, data, expires_at)
       ON CONFLICT (id) DO NOTHING`,
      [
        chunk.map(([id]) => id),
        chunk.map(([, data]) => data),
        chunk.map(([id]) => {
          if (state.photoExpiry[id]) return state.photoExpiry[id];
          const parsedMs = parseFaceTokenExpiryMs(id);
          return parsedMs ? new Date(parsedMs).toISOString() : null;
        }),
      ],
    );
    for (const [id, data] of chunk) {
      if (!isSupabaseStorageRef(data)) pendingPhotoUploads.push([id, data]);
    }
  }

  return { deletedStorageRefs, pendingPhotoUploads, removedPhotoIds };
}

/** Updates a photo's stored payload to its Supabase Storage reference after async upload completes. */
export async function pgUpdatePhotoStorageRef(id: string, ref: string): Promise<void> {
  const pool = await getPgPool();
  await pool.query("UPDATE at_photos SET data = $2 WHERE id = $1", [id, ref]);
}

/** Purges expired end-of-month face verification tokens and expired sessions from PostgreSQL. */
export async function pgPurgeExpiredData(nowMs = Date.now()): Promise<{
  purgedFaceTokens: number;
  prunedSessions: number;
  deletedStorageRefs: string[];
}> {
  const pool = await getPgPool();
  const nowIso = new Date(nowMs).toISOString();
  const [photoRes, sessRes] = await Promise.all([
    pool.query<{ id: string; data: string }>(
      "DELETE FROM at_photos WHERE expires_at IS NOT NULL AND expires_at <= $1::timestamptz RETURNING id, data",
      [nowIso],
    ),
    pool.query("DELETE FROM at_sessions WHERE expires_at <= $1", [nowMs]),
  ]);

  const purgedIds: string[] = [];
  const deletedStorageRefs: string[] = [];
  for (const row of photoRes.rows) {
    purgedIds.push(String(row.id));
    if (isSupabaseStorageRef(row.data)) deletedStorageRefs.push(String(row.data));
  }
  const prunedSessions = sessRes.rowCount ?? 0;
  if (purgedIds.length > 0 || prunedSessions > 0) {
    invalidatePgStateCache();
    invalidateCachedPhotos(purgedIds);
  }
  return {
    purgedFaceTokens: purgedIds.length,
    prunedSessions,
    deletedStorageRefs,
  };
}

/** Runs a PostgreSQL read-modify-write cycle serialized under a transaction-scoped advisory lock. */
export async function pgRunTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const pool = await getPgPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [PG_MUTATION_LOCK_KEY]);
    const res = await fn(client);
    await client.query("COMMIT");
    return res;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
