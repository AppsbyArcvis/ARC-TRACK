/**
 * ARC-TRACK unified API engine. Implements every /api/* route against a plain state object so the
 * Node PostgreSQL/SQLite server (`server/api.ts`) and browser IndexedDB fallback (`src/localApi.ts`)
 * share a single source of truth for security, biometrics, CORE office/OJT rules, and VISION site/payroll rules.
 */
import {
  CASH_ADVANCE_AMOUNTS,
  DEFAULT_SETTINGS,
  FACE_TOKEN_PREFIX,
  LOAN_AMOUNTS,
  addDays,
  ceoAsCoreWorker,
  computePayroll,
  coreStatusFor,
  endOfMonthExpiryIso,
  fmtDate,
  hasEnrolledBiometrics,
  isCashAdvanceWindowOpen,
  isFaceTokenExpired,
  isWeekday,
  loanBalance,
  matchReceiptItemToBom,
  nextCashAdvanceWindowStart,
  parseKey,
  uid,
  visionStatusFor,
  weekEndFor,
} from "./model.ts";
import type {
  ApprovalStatus,
  Bootstrap,
  CeoProfile,
  CoreAttendance,
  CoreJournal,
  CoreRequest,
  CoreRequestKind,
  CoreRequestStatus,
  CoreRole,
  CoreWorker,
  FinanceKind,
  NoteTag,
  RateType,
  SessionInfo,
  SessionKind,
  Settings,
  StoredVisionPerson,
  VaultSnapshot,
  VisionAttendance,
  VisionBomItem,
  VisionFinanceRequest,
  VisionOvertime,
  VisionPayrollRelease,
  VisionPerson,
  VisionPersonKind,
  VisionReceipt,
  VisionReceiptLine,
  VisionSiteCheckin,
  VisionSiteNote,
} from "./model.ts";
import {
  selectMedoidDescriptor,
  validateLivenessProof,
  verifyFaceAgainstProfile,
  type BiometricStrictness,
} from "./biometrics.ts";
import { seedCoreSample, seedVisionSample } from "./seed.ts";

export interface StoredSession {
  id: string;
  kind: SessionKind;
  personId: string;
  expiresAt: number;
}

export interface EngineState {
  revision: number;
  settings: Settings;
  ceoPinHash: string;
  ceoSalt: string;
  ceo: CeoProfile | null;
  coreWorkers: CoreWorker[];
  coreAttendance: CoreAttendance[];
  coreJournals: CoreJournal[];
  coreRequests: CoreRequest[];
  visionPeople: StoredVisionPerson[];
  visionAttendance: VisionAttendance[];
  visionOvertime: VisionOvertime[];
  visionFinance: VisionFinanceRequest[];
  visionNotes: VisionSiteNote[];
  visionCheckins: VisionSiteCheckin[];
  visionReleases: VisionPayrollRelease[];
  visionBom: VisionBomItem[];
  visionReceipts: VisionReceipt[];
  sessions: StoredSession[];
  photos: Record<string, string>;
  photoExpiry: Record<string, string>;
}

export const COLLECTIONS = [
  "coreWorkers",
  "coreAttendance",
  "coreJournals",
  "coreRequests",
  "visionPeople",
  "visionAttendance",
  "visionOvertime",
  "visionFinance",
  "visionNotes",
  "visionCheckins",
  "visionReleases",
  "visionBom",
  "visionReceipts",
  "sessions",
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];
export type EngineKind = "postgres" | "sqlite" | "device";

export function emptyState(): EngineState {
  return {
    revision: 0,
    settings: { ...DEFAULT_SETTINGS },
    ceoPinHash: "",
    ceoSalt: "",
    ceo: null,
    coreWorkers: [],
    coreAttendance: [],
    coreJournals: [],
    coreRequests: [],
    visionPeople: [],
    visionAttendance: [],
    visionOvertime: [],
    visionFinance: [],
    visionNotes: [],
    visionCheckins: [],
    visionReleases: [],
    visionBom: [],
    visionReceipts: [],
    sessions: [],
    photos: {},
    photoExpiry: {},
  };
}

export interface EngineCrypto {
  hash(secret: string): Promise<{ hash: string; salt: string }>;
  verify(secret: string, hash: string, salt: string): Promise<boolean>;
  token(): string;
  badge(): string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface EngineRequest {
  method: string;
  path: string;
  body: Record<string, any>;
  token: string | null;
}

export interface EngineResponse {
  status: number;
  body: unknown;
  mutated: boolean;
}

const CEO_TTL = 30 * 24 * 3600 * 1000;
const CORE_WORKER_TTL = 30 * 24 * 3600 * 1000;
const VISION_SUPERVISOR_TTL = 18 * 3600 * 1000;
const MAX_PHOTO_CHARS = 4_000_000;
const MAX_AVATAR_CHARS = 900_000;

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v.trim() : fallback);
const num = (v: unknown, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v)
    ? v
    : Number.isFinite(Number(v)) && v !== "" && v != null
      ? Number(v)
      : fallback;
const isKey = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const todayIsoDate = () => new Date().toISOString().slice(0, 10);

function sanitizeDescriptor(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 128) return undefined;
  const out = raw.map(Number);
  return out.every((n) => Number.isFinite(n)) ? out : undefined;
}

function sanitizeDescriptorBank(raw: unknown): number[][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: number[][] = [];
  for (const item of raw) {
    const d = sanitizeDescriptor(item);
    if (d) out.push(d);
    if (out.length >= 8) break;
  }
  return out.length > 0 ? out : undefined;
}

function applyEnrollment(
  target: { faceDescriptor?: number[]; faceDescriptors?: number[][]; faceEnrolledAt?: string; avatarPhoto?: string },
  primaryRaw: unknown,
  bankRaw: unknown,
  photoRaw: unknown,
) {
  const bank = sanitizeDescriptorBank(bankRaw);
  const primary = sanitizeDescriptor(primaryRaw) ?? (bank ? selectMedoidDescriptor(bank) : undefined);
  if (primary) {
    target.faceDescriptor = primary;
    target.faceDescriptors = bank ?? [primary];
    target.faceEnrolledAt = new Date().toISOString();
  }
  if (typeof photoRaw === "string" && photoRaw.startsWith("data:image/") && photoRaw.length < MAX_AVATAR_CHARS) {
    target.avatarPhoto = photoRaw;
  }
}

function clearEnrollment(target: { faceDescriptor?: number[]; faceDescriptors?: number[][]; faceEnrolledAt?: string }) {
  target.faceDescriptor = undefined;
  target.faceDescriptors = undefined;
  target.faceEnrolledAt = undefined;
}

export function publicVisionPerson(p: StoredVisionPerson): VisionPerson {
  const { passHash, passSalt, ...rest } = p;
  void passSalt;
  return { ...rest, hasPasscode: Boolean(passHash) };
}

export function putPhoto(
  state: EngineState,
  dataUrl: unknown,
  opts?: { kind?: "face-token" | "photo"; date?: string },
): string | undefined {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return undefined;
  if (dataUrl.length > MAX_PHOTO_CHARS) throw new HttpError(413, "Photo is too large");
  if (opts?.kind === "face-token") {
    const expIso = endOfMonthExpiryIso(opts.date);
    const ym = expIso.slice(0, 7).replace("-", "");
    const id = `${FACE_TOKEN_PREFIX}${ym}-${uid()}${uid()}`;
    state.photos[id] = dataUrl;
    state.photoExpiry[id] = expIso;
    return id;
  }
  const id = `ph-${uid()}${uid()}`;
  state.photos[id] = dataUrl;
  return id;
}

function removePhotos(state: EngineState, ids: (string | undefined)[]) {
  for (const id of ids) {
    if (!id) continue;
    delete state.photos[id];
    delete state.photoExpiry[id];
  }
}

/** Removes expired end-of-month face verification tokens from state and returns purged token IDs. */
export function purgeExpiredFaceTokensInState(state: EngineState, nowMs = Date.now()): string[] {
  const purged: string[] = [];
  for (const id of Object.keys(state.photos)) {
    if (isFaceTokenExpired(id, state.photoExpiry[id], nowMs)) {
      delete state.photos[id];
      delete state.photoExpiry[id];
      purged.push(id);
    }
  }
  return purged;
}

function newSession(state: EngineState, kind: SessionKind, personId: string, crypto: EngineCrypto): StoredSession {
  const now = Date.now();
  state.sessions = state.sessions.filter((s) => s.expiresAt > now);
  const ttl = kind === "ceo" ? CEO_TTL : kind === "core-worker" ? CORE_WORKER_TTL : VISION_SUPERVISOR_TTL;
  const s: StoredSession = { id: crypto.token(), kind, personId, expiresAt: now + ttl };
  state.sessions.push(s);
  return s;
}

export function findSession(state: EngineState, token: string | null): StoredSession | null {
  if (!token) return null;
  const s = state.sessions.find((x) => x.id === token);
  if (!s || s.expiresAt < Date.now()) return null;
  if (s.kind === "ceo") {
    return state.ceo && s.personId === state.ceo.id ? s : null;
  }
  if (s.kind === "core-worker") {
    return state.coreWorkers.some((w) => w.id === s.personId) ? s : null;
  }
  return state.visionPeople.some((p) => p.kind === "supervisor" && p.id === s.personId) ? s : null;
}

export function isPhotoAllowedForSession(state: EngineState, session: StoredSession | null, photoId: string): boolean {
  if (!session || !photoId) return false;
  if (session.kind === "ceo") return true;
  if (session.kind === "core-worker") {
    return state.coreAttendance.some(
      (a) =>
        a.workerId === session.personId &&
        (a.facePhotoId === photoId || a.sitePhotoId === photoId || a.sitePhotoOutId === photoId),
    );
  }
  const crewIds = new Set([
    session.personId,
    ...state.visionPeople.filter((p) => p.kind === "worker" && p.supervisorId === session.personId).map((p) => p.id),
  ]);
  if (
    state.visionCheckins.some(
      (c) => c.supervisorId === session.personId && (c.sitePhotoId === photoId || c.facePhotoId === photoId),
    )
  ) {
    return true;
  }
  if (state.visionAttendance.some((a) => crewIds.has(a.workerId) && (a.inPhotoId === photoId || a.outPhotoId === photoId))) {
    return true;
  }
  if (
    state.visionOvertime.some(
      (o) =>
        crewIds.has(o.workerId) &&
        (o.beforePhotoId === photoId ||
          o.afterPhotoId === photoId ||
          o.startFaceId === photoId ||
          o.endFaceId === photoId),
    )
  ) {
    return true;
  }
  if (state.visionReceipts.some((r) => r.siteId === session.personId && r.photoId === photoId)) {
    return true;
  }
  return false;
}

export function buildBootstrap(state: EngineState, session: StoredSession | null, engineName: EngineKind = "sqlite"): Bootstrap {
  const info: SessionInfo | null = session ? { kind: session.kind, personId: session.personId } : null;
  const base: Bootstrap = {
    engine: engineName,
    revision: state.revision || 0,
    settings: state.settings,
    session: info,
    ceo: null,
    core: { workers: [], attendance: [], journals: [], requests: [] },
    vision: { people: [], attendance: [], overtime: [], finance: [], notes: [], checkins: [], releases: [], bom: [], receipts: [] },
  };
  if (!session) return base;

  if (session.kind === "ceo") {
    return {
      ...base,
      ceoAuth: state.ceoPinHash ? { hash: state.ceoPinHash, salt: state.ceoSalt } : undefined,
      ceo: state.ceo,
      core: {
        workers: state.coreWorkers,
        attendance: state.coreAttendance,
        journals: state.coreJournals,
        requests: state.coreRequests,
      },
      vision: {
        people: state.visionPeople.map(publicVisionPerson),
        attendance: state.visionAttendance,
        overtime: state.visionOvertime,
        finance: state.visionFinance,
        notes: state.visionNotes,
        checkins: state.visionCheckins,
        releases: state.visionReleases,
        bom: state.visionBom,
        receipts: state.visionReceipts,
      },
    };
  }

  if (session.kind === "core-worker") {
    const me = state.coreWorkers.find((w) => w.id === session.personId);
    if (!me) return { ...base, session: null };
    return {
      ...base,
      core: {
        workers: [me],
        attendance: state.coreAttendance.filter((a) => a.workerId === me.id),
        journals: state.coreJournals.filter((j) => j.workerId === me.id),
        requests: state.coreRequests.filter((r) => r.workerId === me.id),
      },
    };
  }

  const me = state.visionPeople.find((p) => p.kind === "supervisor" && p.id === session.personId);
  if (!me) return { ...base, session: null };
  const crew = state.visionPeople.filter((p) => p.kind === "worker" && p.supervisorId === me.id);
  const ids = new Set([me.id, ...crew.map((c) => c.id)]);
  return {
    ...base,
    vision: {
      people: [publicVisionPerson(me), ...crew.map(publicVisionPerson)],
      attendance: state.visionAttendance.filter((a) => ids.has(a.workerId)),
      overtime: state.visionOvertime.filter((o) => ids.has(o.workerId)),
      finance: state.visionFinance.filter((f) => ids.has(f.workerId)),
      notes: state.visionNotes.filter((n) => n.authorId === me.id || n.siteId === me.id || (n.workerId != null && ids.has(n.workerId))),
      checkins: state.visionCheckins.filter((c) => c.supervisorId === me.id),
      releases: state.visionReleases.filter((r) => !r.siteId || r.siteId === me.id),
      bom: state.visionBom.filter((b) => b.siteId === me.id),
      receipts: state.visionReceipts.filter((r) => r.siteId === me.id),
    },
  };
}

function verifyPersonBiometrics(
  state: EngineState,
  p: { name: string; faceDescriptor?: number[]; faceDescriptors?: number[][]; faceEnrolledAt?: string; avatarPhoto?: string },
  body: Record<string, any>,
  opts: { allowInitialEnroll?: boolean; allowManualOverride?: boolean; label?: string } = {},
): { livenessVerified: boolean; manualOverride?: boolean } {
  if (body.captureMode === "manual-override") {
    if (!opts.allowManualOverride) {
      throw new HttpError(403, "Manual photo override is only allowed for site supervisors or executives.");
    }
    if (typeof body.facePhoto !== "string" || !body.facePhoto.startsWith("data:image/")) {
      throw new HttpError(400, "A photo of the worker is required for manual override.");
    }
    if (str(body.overrideReason).length < 3) {
      throw new HttpError(400, "Please provide a brief reason for the manual override.");
    }
    return { livenessVerified: false, manualOverride: true };
  }

  const enrolled = hasEnrolledBiometrics(p);
  const strictCam =
    state.settings.strictHardwareCamera ||
    state.settings.requireFaceMatch ||
    state.settings.requireLiveness !== false ||
    enrolled;

  if (body.captureMode === "fallback") {
    if (strictCam) {
      throw new HttpError(403, "Camera fallback is disabled when biometric verification is active.");
    }
    return { livenessVerified: false };
  }

  const livenessRequired = state.settings.requireLiveness !== false;
  if (livenessRequired) {
    const lv = validateLivenessProof(body.livenessProof);
    if (!lv.ok) {
      throw new HttpError(403, lv.error || "3D liveness anti-spoof verification failed.");
    }
  }

  const canEnroll = !enrolled && (Boolean(opts.allowInitialEnroll) || state.settings.autoEnrollFirstClock);
  if (state.settings.requireFaceMatch) {
    if (!enrolled && !canEnroll) {
      throw new HttpError(
        403,
        `${p.name} does not have an enrolled 3D Face ID yet. ${opts.label || "Administrator"} enrollment is required first.`,
      );
    }

    if (enrolled) {
      const live = sanitizeDescriptor(body.liveDescriptor);
      if (!live) {
        throw new HttpError(403, "Live 128-D biometric face descriptor is required.");
      }
      const strictness: BiometricStrictness = state.settings.faceStrictness === "standard" ? "standard" : "strict";
      const cmp = verifyFaceAgainstProfile(live, p.faceDescriptor, p.faceDescriptors, strictness);
      if (!cmp.matched) {
        throw new HttpError(403, `Biometric face mismatch (${cmp.similarityPct}% similarity). Verification denied.`);
      }
    } else if (canEnroll) {
      const bank = sanitizeDescriptorBank(body.enrollDescriptors);
      const primary = sanitizeDescriptor(body.enrollDescriptor);
      if (!bank && !primary) {
        throw new HttpError(403, "Live 3D biometric enrollment samples are required.");
      }
      applyEnrollment(p, primary, bank, body.portrait || body.facePhoto);
    }
  } else if (canEnroll) {
    applyEnrollment(p, body.enrollDescriptor, body.enrollDescriptors, body.portrait || body.facePhoto);
  }

  return { livenessVerified: livenessRequired };
}

function resolveCoreBadge(state: EngineState, raw: string): CoreWorker {
  const trimmed = raw.trim();
  if (!trimmed) throw new HttpError(400, "Empty badge code");
  const pool: CoreWorker[] = [...(state.ceo ? [ceoAsCoreWorker(state.ceo)] : []), ...state.coreWorkers];

  if (/^ARCVISION:/i.test(trimmed)) {
    throw new HttpError(400, "That is an ARC-VISION field site badge. Switch to ARC-VISION on the welcome screen.");
  }
  if (/^ARCCORE:1:/i.test(trimmed)) {
    const parts = trimmed.split(":");
    const emp = (parts[2] ?? "").trim().toUpperCase();
    const tok = (parts[3] ?? "").trim().toUpperCase();
    const match = pool.find((w) => w.employeeNo.toUpperCase() === emp);
    if (!match) throw new HttpError(404, `Unrecognized badge ID "${emp}"`);
    if (!tok || match.badgeToken.toUpperCase() !== tok) {
      throw new HttpError(403, "This badge has been revoked or reissued. Request an updated ID card.");
    }
    return match;
  }

  const code = trimmed.toUpperCase();
  const match = pool.find((w) => w.employeeNo.toUpperCase() === code || w.id.toUpperCase() === code);
  if (!match) throw new HttpError(404, `Unrecognized CORE badge "${trimmed}"`);
  return match;
}

function resolveVisionBadge(state: EngineState, raw: string): StoredVisionPerson {
  const trimmed = raw.trim();
  if (!trimmed) throw new HttpError(400, "Empty badge code");

  if (/^ARCCORE:/i.test(trimmed)) {
    throw new HttpError(400, "That is an ARC-CORE office badge. Scan an ARC-VISION site badge.");
  }
  if (/^ARCVISION:1:/i.test(trimmed)) {
    const parts = trimmed.split(":");
    const emp = (parts[2] ?? "").trim().toUpperCase();
    const tok = (parts[3] ?? "").trim().toUpperCase();
    const match = state.visionPeople.find((p) => p.employeeNo.toUpperCase() === emp);
    if (!match) throw new HttpError(404, `Unrecognized badge ID "${emp}"`);
    if (!tok || match.badgeToken.toUpperCase() !== tok) {
      throw new HttpError(403, "This badge has been revoked or reissued. Request an updated ID card.");
    }
    return match;
  }

  const code = trimmed.toUpperCase();
  const match = state.visionPeople.find((p) => p.employeeNo.toUpperCase() === code);
  if (!match) throw new HttpError(404, `Unrecognized VISION badge "${trimmed}"`);
  return match;
}

function parseSettingsPatch(cur: Settings, patch: Partial<Settings>): Settings {
  return {
    ...cur,
    appName: str(patch.appName) || cur.appName,
    companyName: str(patch.companyName) || cur.companyName,
    stationCode: (str(patch.stationCode) || cur.stationCode).toUpperCase(),
    officeAddress: str(patch.officeAddress) || cur.officeAddress,
    emailDomain: str(patch.emailDomain).replace(/^@/, "") || cur.emailDomain,
    graceMinutes: patch.graceMinutes != null ? Math.max(0, num(patch.graceMinutes)) : cur.graceMinutes,
    ojtRequiredHours: patch.ojtRequiredHours != null ? Math.max(1, num(patch.ojtRequiredHours)) : cur.ojtRequiredHours,
    currency: str(patch.currency) || cur.currency,
    workDaysPerWeek: patch.workDaysPerWeek != null ? Math.min(7, Math.max(1, num(patch.workDaysPerWeek))) : cur.workDaysPerWeek,
    cashAdvanceWednesdayOnly: patch.cashAdvanceWednesdayOnly ?? cur.cashAdvanceWednesdayOnly,
    requireFaceMatch: patch.requireFaceMatch ?? cur.requireFaceMatch,
    faceStrictness:
      patch.faceStrictness === "standard"
        ? "standard"
        : patch.faceStrictness === "strict"
          ? "strict"
          : cur.faceStrictness,
    requireLiveness: patch.requireLiveness ?? cur.requireLiveness,
    autoEnrollFirstClock: patch.autoEnrollFirstClock ?? cur.autoEnrollFirstClock,
    strictHardwareCamera: patch.strictHardwareCamera ?? cur.strictHardwareCamera,
  };
}

function syncVisionDefaults(p: Record<string, any>): StoredVisionPerson {
  return { ...p } as StoredVisionPerson;
}

export async function handleEngine(
  state: EngineState,
  req: EngineRequest,
  crypto: EngineCrypto,
  engineName: EngineKind = "sqlite",
): Promise<EngineResponse> {
  const [pathname, rawQuery = ""] = req.path.split("?");
  const query = new URLSearchParams(rawQuery);
  const { method, body } = req;
  const session = findSession(state, req.token);

  const ok = (extra: Record<string, unknown> = {}, s: StoredSession | null = session): EngineResponse => {
    state.revision = (state.revision || 0) + 1;
    return {
      status: 200,
      body: { ...buildBootstrap(state, s, engineName), ...extra },
      mutated: true,
    };
  };

  const requireCeo = () => {
    if (session?.kind !== "ceo") throw new HttpError(403, "Executive administrator access required");
    return session;
  };
  const requireSession = () => {
    if (!session) throw new HttpError(401, "Your session expired. Sign in again.");
    return session;
  };

  const findVisionPerson = (id: unknown) => state.visionPeople.find((p) => p.id === id);
  const visionCrewMember = (id: unknown) => {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const w = findVisionPerson(id);
    if (!w) throw new HttpError(404, "Site personnel not found");
    if (s.kind === "vision-supervisor" && w.id !== s.personId && (w.kind !== "worker" || w.supervisorId !== s.personId)) {
      throw new HttpError(403, `${w.name} is not assigned to your site`);
    }
    return w;
  };

  /* ============================================================================================ */
  /* Shared Health, Bootstrap, Photos, Sync & Auth                                                */
  /* ============================================================================================ */

  if (method === "GET" && pathname === "/api/health") {
    return { status: 200, body: { ok: true, engine: engineName, revision: state.revision || 0 }, mutated: false };
  }

  if (method === "GET" && pathname === "/api/bootstrap") {
    return { status: 200, body: buildBootstrap(state, session, engineName), mutated: false };
  }

  const photoMatch = /^\/api\/photos\/([\w-]+)$/.exec(pathname);
  if (method === "GET" && photoMatch) {
    const s = requireSession();
    const pid = photoMatch[1];
    if (!isPhotoAllowedForSession(state, s, pid)) {
      throw new HttpError(403, "You do not have access to this verification photo");
    }
    if (isFaceTokenExpired(pid, state.photoExpiry[pid])) {
      delete state.photos[pid];
      delete state.photoExpiry[pid];
      return { status: 410, body: { error: "Face verification token expired at end of month", expired: true }, mutated: false };
    }
    const data = state.photos[pid];
    if (!data) throw new HttpError(404, "Photo not found");
    return { status: 200, body: { data, expiresAt: state.photoExpiry[pid] }, mutated: false };
  }

  /* ---------- Vault export / restore (ARC-TRACK + Legacy ARC-CORE / ARC-VISION) ---------- */
  if (method === "GET" && pathname === "/api/sync/export") {
    requireCeo();
    const includePhotos = query.get("includePhotos") !== "0" && query.get("includePhotos") !== "false";
    const snapshot: VaultSnapshot = {
      format: "arc-track-v1",
      revision: state.revision || 1,
      settings: state.settings,
      ceo: state.ceo,
      ceoAuth: { hash: state.ceoPinHash, salt: state.ceoSalt },
      core: {
        workers: state.coreWorkers,
        attendance: state.coreAttendance,
        journals: state.coreJournals,
        requests: state.coreRequests,
      },
      vision: {
        people: state.visionPeople,
        attendance: state.visionAttendance,
        overtime: state.visionOvertime,
        finance: state.visionFinance,
        notes: state.visionNotes,
        checkins: state.visionCheckins,
        releases: state.visionReleases,
        bom: state.visionBom,
        receipts: state.visionReceipts,
      },
      ...(includePhotos ? { photos: state.photos } : {}),
    };
    return { status: 200, body: { snapshot }, mutated: false };
  }

  if (method === "POST" && pathname === "/api/sync/restore") {
    const rawSnap = (body.snapshot ?? body.vault ?? body) as Record<string, any>;
    const mode = body.mode === "merge" ? "merge" : "replace";

    const isArcTrack = rawSnap?.format === "arc-track-v1" || Boolean(rawSnap?.core && rawSnap?.vision);
    const isLegacyCore = !isArcTrack && Boolean(rawSnap?.settings && Array.isArray(rawSnap?.workers));
    const isLegacyVision =
      !isArcTrack && !isLegacyCore && Boolean(rawSnap?.settings && Array.isArray(rawSnap?.people));

    if (!isArcTrack && !isLegacyCore && !isLegacyVision) {
      throw new HttpError(400, "Invalid ARC-TRACK, ARC-CORE, or ARC-VISION backup snapshot");
    }

    if (mode === "merge" && session?.kind !== "ceo") {
      throw new HttpError(403, "Executive administrator access required to merge a legacy backup");
    }

    if (state.settings.initialized && session?.kind !== "ceo") {
      const snapAuth = rawSnap.ceoAuth as { hash?: string; salt?: string } | undefined;
      const sameOrg = Boolean(snapAuth?.hash && snapAuth.hash === state.ceoPinHash && snapAuth.salt === state.ceoSalt);
      const higherRev = typeof rawSnap.revision === "number" && rawSnap.revision > (state.revision || 0);
      if (!(sameOrg && higherRev && engineName !== "postgres")) {
        throw new HttpError(409, "Workspace already has active data");
      }
    }

    if (isArcTrack) {
      const snap = rawSnap as Partial<VaultSnapshot>;
      if (!snap.settings || !snap.ceoAuth?.hash || !snap.ceoAuth?.salt || !snap.core || !snap.vision) {
        throw new HttpError(400, "Incomplete ARC-TRACK backup snapshot");
      }
      state.settings = { ...DEFAULT_SETTINGS, ...snap.settings, initialized: true };
      state.ceoPinHash = String(snap.ceoAuth.hash);
      state.ceoSalt = String(snap.ceoAuth.salt);
      state.ceo = snap.ceo ?? null;
      state.coreWorkers = Array.isArray(snap.core.workers) ? snap.core.workers : [];
      state.coreAttendance = Array.isArray(snap.core.attendance) ? snap.core.attendance : [];
      state.coreJournals = Array.isArray(snap.core.journals) ? snap.core.journals : [];
      state.coreRequests = Array.isArray(snap.core.requests) ? snap.core.requests : [];
      state.visionPeople = Array.isArray(snap.vision.people) ? snap.vision.people.map(syncVisionDefaults) : [];
      state.visionAttendance = Array.isArray(snap.vision.attendance) ? snap.vision.attendance : [];
      state.visionOvertime = Array.isArray(snap.vision.overtime) ? snap.vision.overtime : [];
      state.visionFinance = Array.isArray(snap.vision.finance) ? snap.vision.finance : [];
      state.visionNotes = Array.isArray(snap.vision.notes) ? snap.vision.notes : [];
      state.visionCheckins = Array.isArray(snap.vision.checkins) ? snap.vision.checkins : [];
      state.visionReleases = Array.isArray(snap.vision.releases) ? snap.vision.releases : [];
      state.visionBom = Array.isArray(snap.vision.bom) ? snap.vision.bom : [];
      state.visionReceipts = Array.isArray(snap.vision.receipts) ? snap.vision.receipts : [];
      if (snap.photos && typeof snap.photos === "object") {
        state.photos = { ...snap.photos };
      }
      state.revision = Math.max(state.revision || 0, Number(snap.revision || 0));
    } else if (isLegacyCore) {
      if (mode === "replace") {
        if (!rawSnap.ceoAuth?.hash || !rawSnap.ceoAuth?.salt) {
          throw new HttpError(400, "Legacy ARC-CORE backup is missing administrator credentials");
        }
        state.settings = {
          ...DEFAULT_SETTINGS,
          ...rawSnap.settings,
          appName: "ARC-TRACK",
          initialized: true,
        };
        state.ceoPinHash = String(rawSnap.ceoAuth.hash);
        state.ceoSalt = String(rawSnap.ceoAuth.salt);
        if (rawSnap.ceo) {
          state.ceo = {
            id: "ceo",
            name: String(rawSnap.ceo.name || "Executive"),
            role: "Chief Executive Officer",
            position: String(rawSnap.ceo.position || "Chief Executive Officer"),
            department: String(rawSnap.ceo.department || "Executive Office"),
            email: String(rawSnap.ceo.email || ""),
            phone: String(rawSnap.ceo.phone || ""),
            employeeNo: String(rawSnap.ceo.employeeNo || "ARC-0001"),
            badgeToken: String(rawSnap.ceo.badgeToken || crypto.badge()),
            startDate: String(rawSnap.ceo.startDate || todayIsoDate()),
            shiftStart: Number(rawSnap.ceo.shiftStart ?? 540),
            shiftEnd: Number(rawSnap.ceo.shiftEnd ?? 1020),
            avatarPhoto: rawSnap.ceo.avatarPhoto,
            faceDescriptor: rawSnap.ceo.faceDescriptor,
            faceDescriptors: rawSnap.ceo.faceDescriptors,
            faceEnrolledAt: rawSnap.ceo.faceEnrolledAt,
          };
        }
        state.visionPeople = [];
        state.visionAttendance = [];
        state.visionOvertime = [];
        state.visionFinance = [];
        state.visionNotes = [];
        state.visionCheckins = [];
        state.visionReleases = [];
        state.photos = {};
      }
      const workers = (rawSnap.workers as CoreWorker[]).filter((w) => !w.isCeo && w.id !== "ceo");
      state.coreWorkers = workers.map((w) => ({ ...w }));
      state.coreAttendance = (Array.isArray(rawSnap.attendance) ? rawSnap.attendance : []).map((a: any) => {
        const next: CoreAttendance = {
          id: String(a.id),
          workerId: String(a.workerId),
          date: String(a.date),
          timeIn: a.timeIn ?? null,
          timeOut: a.timeOut ?? null,
          status: a.status,
          faceScore: a.faceScore,
          captureMode: a.captureMode,
          livenessVerified: a.livenessVerified,
          station: a.station,
          location: a.location,
        };
        if (typeof a.facePhoto === "string" && a.facePhoto.startsWith("data:image/")) {
          next.facePhotoId = putPhoto(state, a.facePhoto);
        } else if (a.facePhotoId) {
          next.facePhotoId = a.facePhotoId;
        }
        if (typeof a.sitePhoto === "string" && a.sitePhoto.startsWith("data:image/")) {
          next.sitePhotoId = putPhoto(state, a.sitePhoto);
        } else if (a.sitePhotoId) {
          next.sitePhotoId = a.sitePhotoId;
        }
        if (typeof a.sitePhotoOut === "string" && a.sitePhotoOut.startsWith("data:image/")) {
          next.sitePhotoOutId = putPhoto(state, a.sitePhotoOut);
        } else if (a.sitePhotoOutId) {
          next.sitePhotoOutId = a.sitePhotoOutId;
        }
        return next;
      });
      state.coreJournals = Array.isArray(rawSnap.journals) ? rawSnap.journals : [];
      state.coreRequests = Array.isArray(rawSnap.requests) ? rawSnap.requests : [];
    } else if (isLegacyVision) {
      const legacyPeople = rawSnap.people as (Omit<VisionPerson, "kind"> & { kind: string; passHash?: string; passSalt?: string })[];
      if (mode === "replace") {
        if (!rawSnap.ceoAuth?.hash || !rawSnap.ceoAuth?.salt) {
          throw new HttpError(400, "Legacy ARC-VISION backup is missing administrator credentials");
        }
        state.settings = {
          ...DEFAULT_SETTINGS,
          ...rawSnap.settings,
          appName: "ARC-TRACK",
          initialized: true,
        };
        state.ceoPinHash = String(rawSnap.ceoAuth.hash);
        state.ceoSalt = String(rawSnap.ceoAuth.salt);
        const ceoSrc = legacyPeople.find((p) => p.kind === "ceo" || p.id === "ceo");
        if (ceoSrc) {
          state.ceo = {
            id: "ceo",
            name: ceoSrc.name,
            role: "Chief Executive Officer",
            position: "Chief Executive Officer",
            department: "Executive Office",
            email: `ceo@${state.settings.emailDomain}`,
            phone: ceoSrc.phone || "",
            employeeNo: ceoSrc.employeeNo || "ARC-0001",
            badgeToken: ceoSrc.badgeToken || crypto.badge(),
            startDate: ceoSrc.startDate || todayIsoDate(),
            shiftStart: ceoSrc.shiftStart ?? 540,
            shiftEnd: ceoSrc.shiftEnd ?? 1020,
            avatarPhoto: ceoSrc.avatarPhoto,
            faceDescriptor: ceoSrc.faceDescriptor,
            faceDescriptors: ceoSrc.faceDescriptors,
            faceEnrolledAt: ceoSrc.faceEnrolledAt,
          };
        }
        state.coreWorkers = [];
        state.coreAttendance = [];
        state.coreJournals = [];
        state.coreRequests = [];
        state.photos = {};
      }
      state.visionPeople = legacyPeople
        .filter((p) => p.kind === "supervisor" || p.kind === "worker")
        .map((p) => ({ ...p, kind: p.kind as VisionPersonKind }));
      state.visionAttendance = Array.isArray(rawSnap.attendance) ? rawSnap.attendance : [];
      state.visionOvertime = Array.isArray(rawSnap.overtime) ? rawSnap.overtime : [];
      state.visionFinance = Array.isArray(rawSnap.finance) ? rawSnap.finance : [];
      state.visionNotes = Array.isArray(rawSnap.notes) ? rawSnap.notes : [];
      state.visionCheckins = Array.isArray(rawSnap.checkins) ? rawSnap.checkins : [];
      state.visionReleases = Array.isArray(rawSnap.releases) ? rawSnap.releases : [];
      if (rawSnap.photos && typeof rawSnap.photos === "object") {
        state.photos = { ...state.photos, ...rawSnap.photos };
      }
    }

    state.visionNotes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    let nextSession = session;
    const restoreSession = body.restoreSession as { kind?: SessionKind; personId?: string } | undefined;
    if (req.token && restoreSession?.kind && restoreSession.personId) {
      const validTarget =
        (restoreSession.kind === "ceo" && state.ceo?.id === restoreSession.personId) ||
        (restoreSession.kind === "core-worker" && state.coreWorkers.some((w) => w.id === restoreSession.personId)) ||
        (restoreSession.kind === "vision-supervisor" &&
          state.visionPeople.some((p) => p.kind === "supervisor" && p.id === restoreSession.personId));
      if (validTarget) {
        const ttl =
          restoreSession.kind === "ceo"
            ? CEO_TTL
            : restoreSession.kind === "core-worker"
              ? CORE_WORKER_TTL
              : VISION_SUPERVISOR_TTL;
        nextSession = {
          id: req.token,
          kind: restoreSession.kind,
          personId: restoreSession.personId,
          expiresAt: Date.now() + ttl,
        };
        state.sessions = [...state.sessions.filter((x) => x.id !== req.token), nextSession];
      }
    }

    return ok({}, nextSession);
  }

  /* ---------- First-run setup + Executive Auth ---------- */
  if (method === "POST" && pathname === "/api/setup") {
    if (state.settings.initialized) throw new HttpError(409, "Workspace is already initialized");
    const ceoName = str(body.ceoName);
    const pin = str(body.ceoPin);
    if (ceoName.length < 2) throw new HttpError(400, "Administrator name is required");
    if (pin.length < 4) throw new HttpError(400, "Passcode must be at least 4 characters");
    const today = isKey(body.today) ? body.today : todayIsoDate();
    const emailDomain = (str(body.emailDomain) || "arcvis.com").replace(/^@/, "");

    const { hash, salt } = await crypto.hash(pin);
    state.ceoPinHash = hash;
    state.ceoSalt = salt;
    state.settings = {
      ...DEFAULT_SETTINGS,
      initialized: true,
      appName: str(body.appName) || DEFAULT_SETTINGS.appName,
      companyName: str(body.companyName) || DEFAULT_SETTINGS.companyName,
      stationCode: (str(body.stationCode) || DEFAULT_SETTINGS.stationCode).toUpperCase(),
      officeAddress: str(body.officeAddress) || DEFAULT_SETTINGS.officeAddress,
      emailDomain,
      graceMinutes: Math.max(0, num(body.graceMinutes, 10)),
      ojtRequiredHours: Math.max(1, num(body.ojtRequiredHours, 600)),
      currency: str(body.currency) || DEFAULT_SETTINGS.currency,
      workDaysPerWeek: Math.min(7, Math.max(1, num(body.workDaysPerWeek, 6))),
      cashAdvanceWednesdayOnly: body.cashAdvanceWednesdayOnly !== false,
      requireFaceMatch: true,
      faceStrictness: "strict",
      requireLiveness: true,
      autoEnrollFirstClock: false,
      strictHardwareCamera: true,
    };

    const ceo: CeoProfile = {
      id: "ceo",
      name: ceoName,
      role: "Chief Executive Officer",
      position: str(body.ceoPosition) || "Chief Executive Officer",
      department: str(body.ceoDepartment) || "Executive Office",
      email: str(body.ceoEmail) || `ceo@${emailDomain}`,
      phone: str(body.ceoPhone),
      employeeNo: (str(body.ceoEmployeeNo) || "ARC-0001").toUpperCase(),
      badgeToken: crypto.badge(),
      startDate: today,
      shiftStart: 540,
      shiftEnd: 1020,
    };
    applyEnrollment(ceo, body.ceoFaceDescriptor, body.ceoFaceDescriptors, body.ceoAvatarPhoto);
    state.ceo = ceo;

    const nowMin = body.nowMinutes != null ? num(body.nowMinutes) : undefined;
    if (body.loadCoreSample || body.loadSampleData) {
      await seedCoreSample(state, crypto, today, nowMin);
    }
    if (body.loadVisionSample || body.loadSampleData) {
      await seedVisionSample(state, crypto, today, nowMin);
    }

    const s = newSession(state, "ceo", ceo.id, crypto);
    return ok({ token: s.id }, s);
  }

  if (method === "POST" && pathname === "/api/auth/ceo-login") {
    if (!state.ceoPinHash || !(await crypto.verify(str(body.pin), state.ceoPinHash, state.ceoSalt))) {
      throw new HttpError(401, "Incorrect administrator passcode");
    }
    if (!state.ceo) throw new HttpError(404, "Executive account not initialized");
    const s = newSession(state, "ceo", state.ceo.id, crypto);
    return ok({ token: s.id }, s);
  }

  if (method === "POST" && pathname === "/api/auth/verify-ceo-pin") {
    if (!state.ceoPinHash || !(await crypto.verify(str(body.pin), state.ceoPinHash, state.ceoSalt))) {
      throw new HttpError(401, "Incorrect administrator passcode");
    }
    return { status: 200, body: { ok: true }, mutated: false };
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    state.sessions = state.sessions.filter((s) => s.id !== req.token);
    state.revision = (state.revision || 0) + 1;
    return { status: 200, body: buildBootstrap(state, null, engineName), mutated: true };
  }

  /* ---------- CEO Profile, Badge, Face & Unified Settings ---------- */
  if (method === "POST" && pathname === "/api/ceo/enroll-face") {
    const isCeoAuth =
      session?.kind === "ceo" ||
      (Boolean(body.ceoPin) && Boolean(state.ceoPinHash) && (await crypto.verify(str(body.ceoPin), state.ceoPinHash, state.ceoSalt)));
    if (!isCeoAuth) throw new HttpError(403, "Administrator authorization is required to enroll or reset CEO Face ID");
    if (!state.ceo) throw new HttpError(404, "Executive account not found");

    const hasPayload = Boolean(sanitizeDescriptorBank(body.descriptors) || sanitizeDescriptor(body.descriptor));
    if (hasPayload) {
      applyEnrollment(state.ceo, body.descriptor, body.descriptors, body.photo);
    } else if (body.descriptor === null || body.descriptors === null || body.clearFace === true) {
      clearEnrollment(state.ceo);
    } else {
      throw new HttpError(400, "Valid 128-D face descriptors are required");
    }
    return ok({ ceo: state.ceo });
  }

  if (method === "POST" && pathname === "/api/ceo/reissue-badge") {
    requireCeo();
    if (!state.ceo) throw new HttpError(404, "Executive account not found");
    state.ceo.badgeToken = crypto.badge();
    return ok({ ceo: state.ceo });
  }

  if (method === "PUT" && pathname === "/api/settings") {
    requireCeo();
    if (body.newPin) {
      if (!(await crypto.verify(str(body.currentPin), state.ceoPinHash, state.ceoSalt))) {
        throw new HttpError(401, "Current passcode is incorrect");
      }
      if (str(body.newPin).length < 4) throw new HttpError(400, "New passcode must be at least 4 characters");
      const { hash, salt } = await crypto.hash(str(body.newPin));
      state.ceoPinHash = hash;
      state.ceoSalt = salt;
    }
    if (body.settings && typeof body.settings === "object") {
      state.settings = parseSettingsPatch(state.settings, body.settings as Partial<Settings>);
    }
    if (body.ceoProfile && state.ceo) {
      const emp = str(body.ceoProfile.employeeNo).toUpperCase();
      if (emp) {
        const dupCore = state.coreWorkers.some((w) => w.employeeNo.toUpperCase() === emp);
        const dupVision = state.visionPeople.some((p) => p.employeeNo.toUpperCase() === emp);
        if (dupCore || dupVision) {
          throw new HttpError(409, `Badge ID "${emp}" is already assigned to another person`);
        }
      }
      state.ceo.name = str(body.ceoProfile.name) || state.ceo.name;
      state.ceo.position = str(body.ceoProfile.position) || state.ceo.position;
      state.ceo.department = str(body.ceoProfile.department) || state.ceo.department;
      state.ceo.email = str(body.ceoProfile.email, state.ceo.email);
      state.ceo.phone = str(body.ceoProfile.phone, state.ceo.phone);
      state.ceo.employeeNo = emp || state.ceo.employeeNo;
    }
    return ok();
  }

  if (method === "POST" && pathname === "/api/admin/seed") {
    requireCeo();
    const scope = body.scope === "core" || body.scope === "vision" ? body.scope : "both";
    const today = isKey(body.today) ? body.today : todayIsoDate();
    const nowMin = body.nowMinutes != null ? num(body.nowMinutes) : undefined;
    if (scope === "core" || scope === "both") await seedCoreSample(state, crypto, today, nowMin);
    if (scope === "vision" || scope === "both") await seedVisionSample(state, crypto, today, nowMin);
    return ok();
  }

  if (method === "POST" && (pathname === "/api/admin/clear" || pathname === "/api/admin/clear-workforce")) {
    requireCeo();
    const scope = body.scope === "core" || body.scope === "vision" ? body.scope : "both";
    if (scope === "core" || scope === "both") {
      const idsToDrop = state.coreAttendance.flatMap((a) => [a.facePhotoId, a.sitePhotoId, a.sitePhotoOutId]);
      removePhotos(state, idsToDrop);
      state.coreWorkers = [];
      state.coreAttendance = [];
      state.coreJournals = [];
      state.coreRequests = [];
      state.sessions = state.sessions.filter((s) => s.kind !== "core-worker");
    }
    if (scope === "vision" || scope === "both") {
      const idsToDrop = [
        ...state.visionAttendance.flatMap((a) => [a.inPhotoId, a.outPhotoId]),
        ...state.visionOvertime.flatMap((o) => [o.beforePhotoId, o.afterPhotoId, o.startFaceId, o.endFaceId]),
        ...state.visionCheckins.flatMap((c) => [c.sitePhotoId, c.facePhotoId]),
        ...state.visionReceipts.map((r) => r.photoId),
      ];
      removePhotos(state, idsToDrop);
      state.visionPeople = [];
      state.visionAttendance = [];
      state.visionOvertime = [];
      state.visionFinance = [];
      state.visionNotes = [];
      state.visionCheckins = [];
      state.visionReleases = [];
      state.visionBom = [];
      state.visionReceipts = [];
      state.sessions = state.sessions.filter((s) => s.kind !== "vision-supervisor");
    }
    return ok();
  }

  if (method === "POST" && pathname === "/api/admin/factory-reset") {
    requireCeo();
    if (!(await crypto.verify(str(body.pin), state.ceoPinHash, state.ceoSalt))) {
      throw new HttpError(401, "Incorrect administrator passcode");
    }
    Object.assign(state, emptyState());
    return { status: 200, body: buildBootstrap(state, null, engineName), mutated: true };
  }

  /* ============================================================================================ */
  /* ARC-CORE Routes (/api/core/*)                                                                */
  /* ============================================================================================ */

  if (method === "POST" && pathname === "/api/core/verify-badge") {
    const worker = resolveCoreBadge(state, str(body.code));
    if (body.expectedWorkerId && worker.id !== body.expectedWorkerId) {
      throw new HttpError(403, `That badge belongs to ${worker.name}. Scan your own ID badge.`);
    }
    const today = isKey(body.today) ? body.today : todayIsoDate();
    const todayRec = state.coreAttendance.find((a) => a.workerId === worker.id && a.date === today);
    return {
      status: 200,
      body: {
        worker,
        todayClockedIn: Boolean(todayRec?.timeIn != null),
        todayClockedOut: Boolean(todayRec?.timeOut != null),
      },
      mutated: false,
    };
  }

  if (method === "POST" && pathname === "/api/core/resume") {
    const workerId = str(body.workerId);
    const isCeoTarget = Boolean(state.ceo && workerId === state.ceo.id);
    const target = isCeoTarget ? ceoAsCoreWorker(state.ceo!) : state.coreWorkers.find((w) => w.id === workerId);
    if (!target) throw new HttpError(404, "CORE account not found");

    if (isCeoTarget) {
      if (
        session?.kind !== "ceo" &&
        (!body.ceoPin || !(await crypto.verify(str(body.ceoPin), state.ceoPinHash, state.ceoSalt)))
      ) {
        throw new HttpError(401, "Administrator passcode required");
      }
      verifyPersonBiometrics(state, state.ceo!, body, { allowInitialEnroll: !hasEnrolledBiometrics(state.ceo!) });
      const active = session?.kind === "ceo" ? session : newSession(state, "ceo", state.ceo!.id, crypto);
      return ok({ token: active.id }, active);
    }

    verifyPersonBiometrics(state, target, body);
    const s = newSession(state, "core-worker", target.id, crypto);
    return ok({ token: s.id }, s);
  }

  if (method === "POST" && pathname === "/api/core/clock-in") {
    const workerId = str(body.workerId);
    const isCeoTarget = Boolean(state.ceo && workerId === state.ceo.id);
    const targetObj = isCeoTarget ? state.ceo! : state.coreWorkers.find((w) => w.id === workerId);
    if (!targetObj) throw new HttpError(404, "Worker not found");
    const targetView = isCeoTarget ? ceoAsCoreWorker(state.ceo!) : (targetObj as CoreWorker);

    const pinOk =
      Boolean(body.ceoPin) &&
      Boolean(state.ceoPinHash) &&
      (await crypto.verify(str(body.ceoPin), state.ceoPinHash, state.ceoSalt));
    if (isCeoTarget && session?.kind !== "ceo" && !pinOk) {
      throw new HttpError(401, "Administrator passcode required for CEO verification");
    }

    const date = isKey(body.date) ? body.date : isKey(body.today) ? body.today : todayIsoDate();
    const canEnroll = isCeoTarget && (session?.kind === "ceo" || pinOk);
    const bio = verifyPersonBiometrics(state, targetObj, body, { allowInitialEnroll: canEnroll });

    const facePhotoId = putPhoto(state, body.facePhoto, { kind: "face-token", date });
    const sitePhotoId = putPhoto(state, body.sitePhoto);
    const timeIn = num(body.time);
    const status = coreStatusFor(targetView, timeIn, state.settings.graceMinutes);
    const station = str(body.station) || state.settings.stationCode;
    const location = str(body.location) || state.settings.officeAddress;

    const existing = state.coreAttendance.find((a) => a.workerId === targetView.id && a.date === date);
    let att: CoreAttendance;
    if (existing) {
      existing.timeIn = timeIn;
      existing.timeOut = null;
      existing.status = status;
      existing.facePhotoId = facePhotoId ?? existing.facePhotoId;
      existing.faceScore = body.faceScore != null ? num(body.faceScore) : existing.faceScore;
      existing.captureMode = body.captureMode === "fallback" ? "fallback" : "live";
      existing.livenessVerified = bio.livenessVerified;
      existing.sitePhotoId = sitePhotoId ?? existing.sitePhotoId;
      existing.station = station;
      existing.location = location;
      att = existing;
    } else {
      att = {
        id: `ca-${targetView.id}-${date}`,
        workerId: targetView.id,
        date,
        timeIn,
        timeOut: null,
        status,
        facePhotoId,
        faceScore: body.faceScore != null ? num(body.faceScore) : undefined,
        captureMode: body.captureMode === "fallback" ? "fallback" : "live",
        livenessVerified: bio.livenessVerified,
        sitePhotoId,
        station,
        location,
      };
      state.coreAttendance.push(att);
    }

    let createdRequest: CoreRequest | null = null;
    if (body.lateReason && str(body.lateReason.text)) {
      createdRequest = {
        id: `creq-${uid()}`,
        workerId: targetView.id,
        kind: "late",
        category: str(body.lateReason.category) || "Other",
        from: date,
        to: date,
        reason: str(body.lateReason.text),
        status: "pending",
        filedAt: date,
      };
      state.coreRequests.unshift(createdRequest);
    }

    const active = isCeoTarget
      ? session?.kind === "ceo"
        ? session
        : newSession(state, "ceo", targetView.id, crypto)
      : session?.kind === "core-worker" && session.personId === targetView.id
        ? session
        : newSession(state, "core-worker", targetView.id, crypto);

    return ok({ token: active.id, attendance: att, request: createdRequest, worker: isCeoTarget ? ceoAsCoreWorker(state.ceo!) : targetObj }, active);
  }

  if (method === "POST" && pathname === "/api/core/clock-out") {
    const workerId = str(body.workerId);
    const isCeoTarget = Boolean(state.ceo && workerId === state.ceo.id);
    const targetObj = isCeoTarget ? state.ceo! : state.coreWorkers.find((w) => w.id === workerId);
    if (!targetObj) throw new HttpError(404, "Worker not found");

    const pinOk =
      Boolean(body.ceoPin) &&
      Boolean(state.ceoPinHash) &&
      (await crypto.verify(str(body.ceoPin), state.ceoPinHash, state.ceoSalt));
    const authorized =
      session?.kind === "ceo" ||
      (session?.kind === "core-worker" && session.personId === workerId) ||
      (isCeoTarget && pinOk);
    if (!authorized) {
      throw new HttpError(401, "Sign in to your account before clocking out");
    }

    const date = isKey(body.date) ? body.date : isKey(body.today) ? body.today : todayIsoDate();
    const att = state.coreAttendance.find((a) => a.workerId === workerId && a.date === date);
    if (!att || att.timeIn == null) throw new HttpError(409, `${targetObj.name} has not clocked in today`);
    if (att.timeOut != null) throw new HttpError(409, `${targetObj.name} already clocked out today`);

    const bio = verifyPersonBiometrics(state, targetObj, body);
    att.timeOut = Math.max(att.timeIn, num(body.time));
    const outPhotoId = putPhoto(state, body.sitePhoto);
    if (outPhotoId) att.sitePhotoOutId = outPhotoId;
    if (bio.livenessVerified) att.livenessVerified = true;

    let createdJournal: CoreJournal | null = null;
    const note = str(body.note);
    if (note) {
      createdJournal = {
        id: `cj-${uid()}`,
        workerId,
        date,
        summary: note.split("\n")[0].slice(0, 72),
        tasks: note,
      };
      state.coreJournals.unshift(createdJournal);
    }

    return ok({ attendance: att, journal: createdJournal, worker: isCeoTarget ? ceoAsCoreWorker(state.ceo!) : targetObj });
  }

  const coreEnrollMatch = /^\/api\/core\/workers\/([^/]+)\/enroll-face$/.exec(pathname);
  if (method === "POST" && coreEnrollMatch) {
    const targetId = decodeURIComponent(coreEnrollMatch[1]);
    const isCeoTarget = Boolean(state.ceo && targetId === state.ceo.id);
    const target = isCeoTarget ? state.ceo! : state.coreWorkers.find((w) => w.id === targetId);
    if (!target) throw new HttpError(404, "Worker not found");

    const isCeoAuth =
      session?.kind === "ceo" ||
      (Boolean(body.ceoPin) && Boolean(state.ceoPinHash) && (await crypto.verify(str(body.ceoPin), state.ceoPinHash, state.ceoSalt)));
    const isAllowedSelfInitial =
      !isCeoTarget &&
      !hasEnrolledBiometrics(target) &&
      (state.settings.autoEnrollFirstClock || (session?.kind === "core-worker" && session.personId === target.id));

    if (!isCeoAuth && !isAllowedSelfInitial) {
      throw new HttpError(403, "Administrator authorization is required to enroll or reset Face ID");
    }
    if (!isCeoAuth && state.settings.requireLiveness !== false && (body.descriptor || body.descriptors)) {
      const lv = validateLivenessProof(body.livenessProof);
      if (!lv.ok) throw new HttpError(403, lv.error || "3D live enrollment verification failed.");
    }

    const hasPayload = Boolean(sanitizeDescriptorBank(body.descriptors) || sanitizeDescriptor(body.descriptor));
    if (hasPayload) {
      applyEnrollment(target, body.descriptor, body.descriptors, body.photo);
    } else if (body.descriptor === null || body.descriptors === null || body.clearFace === true) {
      if (!isCeoAuth) throw new HttpError(403, "Only the administrator can clear Face ID");
      clearEnrollment(target);
    } else {
      throw new HttpError(400, "Valid 128-D face descriptors are required");
    }

    return ok({ worker: isCeoTarget ? ceoAsCoreWorker(state.ceo!) : target });
  }

  const coreReissueMatch = /^\/api\/core\/workers\/([^/]+)\/reissue-badge$/.exec(pathname);
  if (method === "POST" && coreReissueMatch) {
    requireCeo();
    const targetId = decodeURIComponent(coreReissueMatch[1]);
    if (state.ceo && targetId === state.ceo.id) {
      state.ceo.badgeToken = crypto.badge();
      return ok({ worker: ceoAsCoreWorker(state.ceo) });
    }
    const target = state.coreWorkers.find((w) => w.id === targetId);
    if (!target) throw new HttpError(404, "Worker not found");
    target.badgeToken = crypto.badge();
    return ok({ worker: target });
  }

  const coreWorkerMatch = /^\/api\/core\/workers(?:\/([^/]+))?$/.exec(pathname);
  if (coreWorkerMatch && (method === "POST" || method === "PUT")) {
    requireCeo();
    const pathId = coreWorkerMatch[1] ? decodeURIComponent(coreWorkerMatch[1]) : undefined;
    const workerId = pathId || str(body.id) || `cw-${uid()}`;
    if (workerId === "ceo" || body.isCeo) {
      throw new HttpError(400, "Update executive profile in Settings");
    }
    const existing = state.coreWorkers.find((w) => w.id === workerId);
    if (method === "PUT" && !existing) throw new HttpError(404, "Worker not found");

    const name = str(body.name);
    const employeeNo = str(body.employeeNo).toUpperCase();
    if (name.length < 2) throw new HttpError(400, "Name is required");
    if (employeeNo.length < 2) throw new HttpError(400, "Employee badge ID is required");
    const dup =
      (state.ceo && state.ceo.employeeNo.toUpperCase() === employeeNo) ||
      state.coreWorkers.some((w) => w.id !== workerId && w.employeeNo.toUpperCase() === employeeNo);
    if (dup) {
      throw new HttpError(409, `Employee badge number "${employeeNo}" is already assigned to another CORE worker.`);
    }

    const role: CoreRole = (["executive", "full-time", "part-time", "ojt"] as CoreRole[]).includes(body.role)
      ? body.role
      : existing?.role ?? "full-time";
    const shiftStart = num(body.shiftStart, 480);
    const shiftEnd = num(body.shiftEnd, 1020);
    if (shiftEnd <= shiftStart) throw new HttpError(400, "Shift end must be after shift start");

    const next: CoreWorker = {
      ...(existing ?? {
        id: workerId,
        badgeToken: crypto.badge(),
        startDate: isKey(body.startDate) ? body.startDate : isKey(body.today) ? body.today : todayIsoDate(),
      }),
      name,
      role,
      position: str(body.position) || existing?.position || "Staff",
      department: str(body.department) || existing?.department || "Operations",
      email: str(body.email),
      phone: str(body.phone),
      employeeNo,
      startDate: isKey(body.startDate) ? body.startDate : existing?.startDate || todayIsoDate(),
      shiftStart,
      shiftEnd,
      requiredHours: role === "ojt" ? Math.max(1, num(body.requiredHours, state.settings.ojtRequiredHours)) : undefined,
      school: role === "ojt" ? str(body.school) || undefined : undefined,
    };

    if (body.clearFace === true || body.faceDescriptor === null) {
      clearEnrollment(next);
    } else if (body.faceDescriptor || body.faceDescriptors) {
      applyEnrollment(next, body.faceDescriptor, body.faceDescriptors, body.avatarPhoto);
    } else if (typeof body.avatarPhoto === "string" && body.avatarPhoto.startsWith("data:image/") && body.avatarPhoto.length < MAX_AVATAR_CHARS) {
      next.avatarPhoto = body.avatarPhoto;
    }

    if (existing) Object.assign(existing, next);
    else state.coreWorkers.unshift(next);

    return ok({ worker: next });
  }

  if (method === "DELETE" && coreWorkerMatch?.[1]) {
    requireCeo();
    const targetId = decodeURIComponent(coreWorkerMatch[1]);
    if (targetId === "ceo") throw new HttpError(400, "The executive account cannot be deleted");
    const target = state.coreWorkers.find((w) => w.id === targetId);
    if (!target) throw new HttpError(404, "Worker not found");
    removePhotos(
      state,
      state.coreAttendance
        .filter((a) => a.workerId === targetId)
        .flatMap((a) => [a.facePhotoId, a.sitePhotoId, a.sitePhotoOutId]),
    );
    state.coreWorkers = state.coreWorkers.filter((w) => w.id !== targetId);
    state.coreAttendance = state.coreAttendance.filter((a) => a.workerId !== targetId);
    state.coreJournals = state.coreJournals.filter((j) => j.workerId !== targetId);
    state.coreRequests = state.coreRequests.filter((r) => r.workerId !== targetId);
    state.sessions = state.sessions.filter((s) => !(s.kind === "core-worker" && s.personId === targetId));
    return ok();
  }

  if (method === "POST" && pathname === "/api/core/journals") {
    const s = requireSession();
    if (s.kind === "vision-supervisor") throw new HttpError(403, "CORE account required");
    const workerId = str(body.workerId);
    if (s.kind !== "ceo" && s.personId !== workerId) {
      throw new HttpError(403, "Cannot file journal entry for another worker");
    }
    const summary = str(body.summary);
    const tasks = str(body.tasks);
    if (!summary || !tasks) throw new HttpError(400, "Summary and tasks are required");
    const journal: CoreJournal = {
      id: `cj-${uid()}`,
      workerId,
      date: isKey(body.date) ? body.date : isKey(body.today) ? body.today : todayIsoDate(),
      summary,
      tasks,
      blockers: str(body.blockers) || undefined,
    };
    state.coreJournals.unshift(journal);
    return ok({ journal });
  }

  if (method === "POST" && pathname === "/api/core/requests") {
    const s = requireSession();
    if (s.kind === "vision-supervisor") throw new HttpError(403, "CORE account required");
    const workerId = str(body.workerId);
    if (s.kind !== "ceo" && s.personId !== workerId) {
      throw new HttpError(403, "Cannot file request for another worker");
    }
    const kind = body.kind as CoreRequestKind;
    if (!(["leave", "late", "absence"] as CoreRequestKind[]).includes(kind)) {
      throw new HttpError(400, "Invalid request kind");
    }
    const from = isKey(body.from) ? body.from : todayIsoDate();
    const to = isKey(body.to) ? body.to : from;
    const reason = str(body.reason);
    if (reason.length < 3) throw new HttpError(400, "Please provide a brief reason");
    const request: CoreRequest = {
      id: `creq-${uid()}`,
      workerId,
      kind,
      category: str(body.category) || "Other",
      from,
      to: to < from ? from : to,
      reason,
      status: "pending",
      filedAt: isKey(body.filedAt) ? body.filedAt : isKey(body.today) ? body.today : todayIsoDate(),
    };
    state.coreRequests.unshift(request);
    return ok({ request });
  }

  const coreReqMatch = /^\/api\/core\/requests\/([^/]+)$/.exec(pathname);
  if (method === "PATCH" && coreReqMatch) {
    requireCeo();
    const reqId = decodeURIComponent(coreReqMatch[1]);
    const r = state.coreRequests.find((x) => x.id === reqId);
    if (!r) throw new HttpError(404, "Request not found");
    const status = body.status as CoreRequestStatus;
    if (status !== "approved" && status !== "declined" && status !== "pending") {
      throw new HttpError(400, "Invalid request status");
    }
    r.status = status;
    r.reviewedAt = new Date().toISOString();

    if (status === "approved" && r.kind === "leave") {
      const start = parseKey(r.from);
      const end = parseKey(r.to);
      for (let d = new Date(start), count = 0; d <= end && count < 60; d.setDate(d.getDate() + 1), count++) {
        if (!isWeekday(d)) continue;
        const k = addDays(r.from, count);
        if (!state.coreAttendance.some((a) => a.workerId === r.workerId && a.date === k)) {
          state.coreAttendance.push({
            id: `ca-${r.workerId}-${k}`,
            workerId: r.workerId,
            date: k,
            timeIn: null,
            timeOut: null,
            status: "leave",
            station: state.settings.stationCode,
            location: state.settings.officeAddress,
          });
        }
      }
    }

    return ok({ request: r });
  }

  /* ============================================================================================ */
  /* ARC-VISION Routes (/api/vision/*)                                                            */
  /* ============================================================================================ */

  const checkSupervisor = async () => {
    const emp = str(body.employeeNo).toUpperCase();
    const sup = state.visionPeople.find((p) => p.kind === "supervisor" && p.employeeNo.toUpperCase() === emp);
    if (!sup || !sup.passHash || !sup.passSalt || !(await crypto.verify(str(body.passcode), sup.passHash, sup.passSalt))) {
      throw new HttpError(401, "Supervisor ID or passcode is incorrect");
    }
    return sup;
  };

  if (method === "POST" && pathname === "/api/vision/supervisor-verify") {
    const sup = await checkSupervisor();
    return { status: 200, body: { supervisor: publicVisionPerson(sup) }, mutated: false };
  }

  if (method === "POST" && pathname === "/api/vision/supervisor-login") {
    const sup = await checkSupervisor();
    if (!isKey(body.date)) throw new HttpError(400, "Missing date");
    if (typeof body.sitePhoto !== "string" || !body.sitePhoto.startsWith("data:image/")) {
      throw new HttpError(400, "A live site photo is required to open your site session");
    }
    // Verify biometrics BEFORE saving photos so failed attempts cannot orphan photos
    const bio = verifyPersonBiometrics(state, sup, body, {
      allowInitialEnroll: !hasEnrolledBiometrics(sup),
      label: "Executive",
    });
    const sitePhotoId = putPhoto(state, body.sitePhoto)!;
    const facePhotoId = putPhoto(state, body.facePhoto, { kind: "face-token", date: body.date });
    const time = num(body.time);
    state.visionCheckins.push({
      id: `ci-${uid()}`,
      supervisorId: sup.id,
      date: body.date,
      time,
      siteName: sup.siteName || "Unassigned site",
      location: str(body.location) || sup.siteAddress || "",
      sitePhotoId,
      facePhotoId,
      faceScore: body.faceScore != null ? num(body.faceScore) : undefined,
      livenessVerified: bio.livenessVerified,
    });
    if (!state.visionAttendance.some((a) => a.workerId === sup.id && a.date === body.date)) {
      state.visionAttendance.push({
        id: `va-${sup.id}-${body.date}`,
        workerId: sup.id,
        date: body.date,
        timeIn: time,
        timeOut: null,
        status: visionStatusFor(sup, time, state.settings.graceMinutes),
        recordedBy: sup.id,
        siteName: sup.siteName,
        inPhotoId: facePhotoId,
        inScore: body.faceScore != null ? num(body.faceScore) : undefined,
        captureMode: "live",
        livenessVerified: bio.livenessVerified,
      });
    }
    const s = newSession(state, "vision-supervisor", sup.id, crypto);
    return ok({ token: s.id }, s);
  }

  if (method === "POST" && pathname === "/api/vision/badge/verify") {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const p = resolveVisionBadge(state, str(body.code));
    if (s.kind === "vision-supervisor" && p.id !== s.personId && (p.kind !== "worker" || p.supervisorId !== s.personId)) {
      throw new HttpError(403, `${p.name} is not assigned to your site`);
    }
    return { status: 200, body: { worker: publicVisionPerson(p) }, mutated: false };
  }

  if (method === "POST" && pathname === "/api/vision/clock-in") {
    const w = visionCrewMember(body.workerId);
    const date = isKey(body.date) ? body.date : isKey(body.today) ? body.today : todayIsoDate();
    if (state.visionAttendance.some((a) => a.workerId === w.id && a.date === date)) {
      throw new HttpError(409, `${w.name} is already clocked in today`);
    }
    const canOverride = session?.kind === "vision-supervisor" || session?.kind === "ceo";
    const bio = verifyPersonBiometrics(state, w, body, { label: "Supervisor or executive", allowManualOverride: canOverride });
    const sup = w.kind === "supervisor" ? w : findVisionPerson(w.supervisorId);
    const time = num(body.time);
    state.visionAttendance.push({
      id: `va-${w.id}-${date}`,
      workerId: w.id,
      date,
      timeIn: time,
      timeOut: null,
      status: visionStatusFor(w, time, state.settings.graceMinutes),
      recordedBy: session!.personId,
      siteName: sup?.siteName,
      inPhotoId: putPhoto(state, body.facePhoto, { kind: "face-token", date }),
      inScore: bio.manualOverride ? undefined : body.faceScore != null ? num(body.faceScore) : undefined,
      captureMode: bio.manualOverride ? "manual-override" : body.captureMode === "fallback" ? "fallback" : "live",
      overrideReason: bio.manualOverride ? str(body.overrideReason) : undefined,
      overrideBy: bio.manualOverride ? session!.personId : undefined,
      livenessVerified: bio.livenessVerified,
    });
    return ok();
  }

  if (method === "POST" && pathname === "/api/vision/clock-out") {
    const w = visionCrewMember(body.workerId);
    const date = isKey(body.date) ? body.date : isKey(body.today) ? body.today : todayIsoDate();
    const a = state.visionAttendance.find((x) => x.workerId === w.id && x.date === date);
    if (!a) throw new HttpError(409, `${w.name} has not clocked in today`);
    if (a.timeOut != null) throw new HttpError(409, `${w.name} already clocked out today`);
    const canOverride = session?.kind === "vision-supervisor" || session?.kind === "ceo";
    const bio = verifyPersonBiometrics(state, w, body, { label: "Supervisor or executive", allowManualOverride: canOverride });
    a.timeOut = Math.max(a.timeIn, num(body.time));
    a.outPhotoId = putPhoto(state, body.facePhoto, { kind: "face-token", date });
    a.outScore = bio.manualOverride ? undefined : body.faceScore != null ? num(body.faceScore) : undefined;
    a.outCaptureMode = bio.manualOverride ? "manual-override" : body.captureMode === "fallback" ? "fallback" : "live";
    if (bio.manualOverride) {
      a.outOverrideReason = str(body.overrideReason);
      a.overrideBy = a.overrideBy || session!.personId;
    }
    if (bio.livenessVerified) a.livenessVerified = true;
    return ok();
  }

  if (method === "POST" && pathname === "/api/vision/overtime") {
    const w = visionCrewMember(body.workerId);
    const today = str(body.today);
    if (!isKey(body.date) || !isKey(today)) throw new HttpError(400, "Pick an overtime date");
    if (body.date <= today) throw new HttpError(400, "Overtime must be requested ahead of time — pick a date after today");
    const start = num(body.plannedStart, -1);
    const end = num(body.plannedEnd, -1);
    if (start < 0 || end <= start) throw new HttpError(400, "Overtime end time must be after the start time");
    if (str(body.reason).length < 3) throw new HttpError(400, "Describe the overtime work");
    if (state.visionOvertime.some((o) => o.workerId === w.id && o.date === body.date && o.status !== "declined")) {
      throw new HttpError(409, `${w.name} already has overtime filed for that date`);
    }
    state.visionOvertime.push({
      id: `ot-${uid()}`,
      workerId: w.id,
      requestedBy: session!.personId,
      date: body.date,
      plannedStart: start,
      plannedEnd: end,
      reason: str(body.reason),
      status: session!.kind === "ceo" ? "approved" : "pending",
      filedAt: today,
      reviewedAt: session!.kind === "ceo" ? today : undefined,
    });
    return ok();
  }

  const otMatch = /^\/api\/vision\/overtime\/([\w-]+)(?:\/(start|end|cancel))?$/.exec(pathname);
  if (otMatch) {
    const ot = state.visionOvertime.find((o) => o.id === otMatch[1]);
    if (!ot) throw new HttpError(404, "Overtime request not found");
    const action = otMatch[2];
    if (method === "PATCH" && !action) {
      requireCeo();
      const status = body.status as ApprovalStatus;
      if (status !== "approved" && status !== "declined") throw new HttpError(400, "Invalid status");
      if (ot.startedAt != null) throw new HttpError(409, "Overtime already started");
      ot.status = status;
      ot.reviewedAt = isKey(body.today) ? body.today : ot.filedAt;
      return ok();
    }
    if (method === "POST" && action === "cancel") {
      visionCrewMember(ot.workerId);
      if (ot.status !== "pending") throw new HttpError(409, "Only pending overtime can be withdrawn");
      state.visionOvertime = state.visionOvertime.filter((o) => o.id !== ot.id);
      return ok();
    }
    if (method === "POST" && action === "start") {
      const w = visionCrewMember(ot.workerId);
      if (ot.status !== "approved") throw new HttpError(409, "This overtime has not been approved by the executive office");
      if (ot.date !== body.today) throw new HttpError(409, `This overtime is scheduled for ${ot.date}`);
      if (ot.startedAt != null) throw new HttpError(409, "Overtime already started");
      if (typeof body.beforePhoto !== "string" || !body.beforePhoto.startsWith("data:image/")) {
        throw new HttpError(400, "Upload a before-overtime photo");
      }
      const canOverride = session?.kind === "vision-supervisor" || session?.kind === "ceo";
      const bio = verifyPersonBiometrics(state, w, body, { label: "Supervisor or executive", allowManualOverride: canOverride });
      ot.startedAt = num(body.time);
      ot.beforePhotoId = putPhoto(state, body.beforePhoto);
      ot.startFaceId = putPhoto(state, body.facePhoto, { kind: "face-token", date: ot.date });
      ot.startScore = bio.manualOverride ? undefined : body.faceScore != null ? num(body.faceScore) : undefined;
      ot.startCaptureMode = bio.manualOverride ? "manual-override" : "live";
      if (bio.manualOverride) ot.overrideReason = str(body.overrideReason);
      ot.livenessVerified = bio.livenessVerified;
      return ok();
    }
    if (method === "POST" && action === "end") {
      const w = visionCrewMember(ot.workerId);
      if (ot.startedAt == null) throw new HttpError(409, "Overtime has not started yet");
      if (ot.endedAt != null) throw new HttpError(409, "Overtime already ended");
      if (typeof body.afterPhoto !== "string" || !body.afterPhoto.startsWith("data:image/")) {
        throw new HttpError(400, "Upload a after-overtime photo".replace("a after", "an after"));
      }
      const canOverride = session?.kind === "vision-supervisor" || session?.kind === "ceo";
      const bio = verifyPersonBiometrics(state, w, body, { label: "Supervisor or executive", allowManualOverride: canOverride });
      const t = num(body.time);
      ot.endedAt = t < ot.startedAt ? t + 1440 : t;
      ot.afterPhotoId = putPhoto(state, body.afterPhoto);
      ot.endFaceId = putPhoto(state, body.facePhoto, { kind: "face-token", date: ot.date });
      ot.endScore = bio.manualOverride ? undefined : body.faceScore != null ? num(body.faceScore) : undefined;
      ot.endCaptureMode = bio.manualOverride ? "manual-override" : "live";
      if (bio.manualOverride) ot.overrideReason = ot.overrideReason || str(body.overrideReason);
      if (bio.livenessVerified) ot.livenessVerified = true;
      return ok();
    }
  }

  if (method === "POST" && pathname === "/api/vision/finance") {
    const w = visionCrewMember(body.workerId);
    const today = str(body.today);
    if (!isKey(today)) throw new HttpError(400, "Missing date");
    const kind = body.kind as FinanceKind;
    const amount = num(body.amount);
    const cur = state.settings.currency;
    if (kind === "cash-advance") {
      if (!(CASH_ADVANCE_AMOUNTS as readonly number[]).includes(amount)) {
        throw new HttpError(400, `Cash advance must be ${cur}1,000, ${cur}1,500 or ${cur}2,000`);
      }
      if (!isCashAdvanceWindowOpen(today, state.settings.cashAdvanceWednesdayOnly)) {
        const nextOpen = nextCashAdvanceWindowStart(today);
        throw new HttpError(
          409,
          `Cash advances must be requested before Wednesday (Sunday–Tuesday) so they can be approved before release. Next window opens ${fmtDate(nextOpen, { weekday: "long", month: "short", day: "numeric" })}.`,
        );
      }
      const wk = weekEndFor(today);
      if (
        state.visionFinance.some(
          (f) => f.workerId === w.id && f.kind === "cash-advance" && f.status !== "declined" && weekEndFor(f.filedAt) === wk,
        )
      ) {
        throw new HttpError(409, `${w.name} already has a cash advance this week`);
      }
    } else if (kind === "loan") {
      if (!(LOAN_AMOUNTS as readonly number[]).includes(amount)) {
        throw new HttpError(400, `Loan must be ${cur}2,000, ${cur}3,000, ${cur}4,000 or ${cur}5,000`);
      }
      const active = state.visionFinance.find(
        (f) => f.workerId === w.id && f.kind === "loan" && (f.status === "pending" || (f.status === "approved" && loanBalance(f, today) > 0)),
      );
      if (active) throw new HttpError(409, `${w.name} still has a ${active.status === "pending" ? "pending" : "unpaid"} loan`);
    } else {
      throw new HttpError(400, "Unknown request type");
    }
    state.visionFinance.push({
      id: `fin-${uid()}`,
      workerId: w.id,
      requestedBy: session!.personId,
      kind,
      amount,
      filedAt: today,
      status: "pending",
      note: str(body.note) || undefined,
    });
    return ok();
  }

  const finMatch = /^\/api\/vision\/finance\/([\w-]+)(?:\/(cancel))?$/.exec(pathname);
  if (finMatch) {
    const f = state.visionFinance.find((x) => x.id === finMatch[1]);
    if (!f) throw new HttpError(404, "Request not found");
    if (method === "PATCH" && !finMatch[2]) {
      requireCeo();
      const status = body.status as ApprovalStatus;
      if (status !== "approved" && status !== "declined") throw new HttpError(400, "Invalid status");
      f.status = status;
      f.reviewedAt = isKey(body.today) ? body.today : f.filedAt;
      return ok();
    }
    if (method === "POST" && finMatch[2] === "cancel") {
      visionCrewMember(f.workerId);
      if (f.status !== "pending") throw new HttpError(409, "Only pending requests can be withdrawn");
      state.visionFinance = state.visionFinance.filter((x) => x.id !== f.id);
      return ok();
    }
  }

  if (method === "POST" && pathname === "/api/vision/notes") {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const text = str(body.text);
    if (text.length < 2) throw new HttpError(400, "Write a note first");
    const tag = (["general", "progress", "safety", "issue"] as NoteTag[]).includes(body.tag) ? (body.tag as NoteTag) : "general";
    const workerId = body.workerId ? visionCrewMember(body.workerId).id : undefined;
    const workerPerson = workerId ? findVisionPerson(workerId) : undefined;
    const explicitSiteId =
      body.siteId && findVisionPerson(body.siteId)?.kind === "supervisor" ? String(body.siteId) : undefined;
    const siteId =
      s.kind === "vision-supervisor"
        ? s.personId
        : explicitSiteId ?? (workerPerson ? (workerPerson.kind === "supervisor" ? workerPerson.id : workerPerson.supervisorId) : undefined);
    state.visionNotes.unshift({
      id: `vn-${uid()}`,
      authorId: s.personId,
      siteId,
      workerId,
      date: isKey(body.today) ? body.today : todayIsoDate(),
      tag,
      text: text.slice(0, 2000),
      createdAt: new Date().toISOString(),
    });
    state.visionNotes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return ok();
  }

  const noteMatch = /^\/api\/vision\/notes\/([\w-]+)$/.exec(pathname);
  if (method === "DELETE" && noteMatch) {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const n = state.visionNotes.find((x) => x.id === noteMatch[1]);
    if (!n) throw new HttpError(404, "Note not found");
    if (s.kind !== "ceo" && n.authorId !== s.personId) throw new HttpError(403, "You can only delete your own notes");
    state.visionNotes = state.visionNotes.filter((x) => x.id !== n.id);
    return ok();
  }

  const visionEnrollMatch = /^\/api\/vision\/people\/([\w-]+)\/enroll-face$/.exec(pathname);
  if (method === "POST" && visionEnrollMatch) {
    const s = requireSession();
    const target = visionCrewMember(visionEnrollMatch[1]);
    if (s.kind !== "ceo") {
      if (hasEnrolledBiometrics(target)) {
        throw new HttpError(403, "Only the executive office can reset an enrolled Face ID");
      }
      if (body.descriptor || body.descriptors) {
        const lv = validateLivenessProof(body.livenessProof);
        if (!lv.ok) throw new HttpError(403, lv.error || "Live 3D liveness check is required to enroll Face ID");
      }
    }
    const hasPayload = Boolean(sanitizeDescriptorBank(body.descriptors) || sanitizeDescriptor(body.descriptor));
    if (hasPayload) {
      applyEnrollment(target, body.descriptor, body.descriptors, body.photo);
    } else if (body.descriptor === null || body.descriptors === null || body.clearFace === true) {
      if (s.kind !== "ceo") throw new HttpError(403, "Only the executive office can clear Face ID");
      clearEnrollment(target);
    } else {
      throw new HttpError(400, "Valid 128-D face descriptors are required");
    }
    return ok({ person: publicVisionPerson(target) });
  }

  const visionReissueMatch = /^\/api\/vision\/people\/([\w-]+)\/reissue-badge$/.exec(pathname);
  if (method === "POST" && visionReissueMatch) {
    requireCeo();
    const target = findVisionPerson(visionReissueMatch[1]);
    if (!target) throw new HttpError(404, "Person not found");
    target.badgeToken = crypto.badge();
    return ok({ person: publicVisionPerson(target) });
  }

  const crewMatch = /^\/api\/vision\/supervisors\/([\w-]+)\/crew$/.exec(pathname);
  if (method === "PUT" && crewMatch) {
    requireCeo();
    const sup = findVisionPerson(crewMatch[1]);
    if (!sup || sup.kind !== "supervisor") throw new HttpError(404, "Supervisor not found");
    const ids = new Set<string>(Array.isArray(body.workerIds) ? body.workerIds.map(String) : []);
    for (const p of state.visionPeople) {
      if (p.kind !== "worker") continue;
      if (ids.has(p.id)) p.supervisorId = sup.id;
      else if (p.supervisorId === sup.id) p.supervisorId = undefined;
    }
    return ok();
  }

  const visionPersonMatch = /^\/api\/vision\/people(?:\/([\w-]+))?$/.exec(pathname);
  if (visionPersonMatch && (method === "POST" || method === "PUT")) {
    requireCeo();
    const existing = visionPersonMatch[1] ? findVisionPerson(visionPersonMatch[1]) : undefined;
    if (method === "PUT" && !existing) throw new HttpError(404, "Person not found");
    const kind: VisionPersonKind = existing?.kind ?? (body.kind === "supervisor" ? "supervisor" : "worker");
    const name = str(body.name);
    const employeeNo = str(body.employeeNo).toUpperCase();
    if (name.length < 2) throw new HttpError(400, "Name is required");
    if (employeeNo.length < 2) throw new HttpError(400, "Employee ID is required");
    const dup =
      (state.ceo && state.ceo.employeeNo.toUpperCase() === employeeNo) ||
      state.visionPeople.some((p) => p.employeeNo.toUpperCase() === employeeNo && p.id !== existing?.id);
    if (dup) {
      throw new HttpError(409, `Employee ID "${employeeNo}" is already assigned to someone else`);
    }

    const shiftStart = num(body.shiftStart, kind === "supervisor" ? 390 : 420);
    const shiftEnd = num(body.shiftEnd, kind === "supervisor" ? 1020 : 960);
    if (shiftEnd <= shiftStart) throw new HttpError(400, "Shift end must be after shift start");
    const rateType: RateType = body.rateType === "weekly" ? "weekly" : "daily";
    const rate = Math.max(0, num(body.rate));
    if (rate <= 0) {
      throw new HttpError(400, kind === "supervisor" ? "Enter the site manager's salary" : "Enter the worker's salary");
    }
    const supervisorId =
      kind === "worker" && body.supervisorId && findVisionPerson(body.supervisorId)?.kind === "supervisor"
        ? String(body.supervisorId)
        : undefined;

    const next: StoredVisionPerson = {
      ...(existing ?? {
        id: `${kind === "supervisor" ? "s" : "vw"}-${uid()}`,
        badgeToken: crypto.badge(),
        startDate: isKey(body.today) ? body.today : todayIsoDate(),
      }),
      kind,
      name,
      role: str(body.role) || existing?.role || (kind === "supervisor" ? "Site Manager" : "Laborer"),
      employeeNo,
      phone: str(body.phone),
      shiftStart,
      shiftEnd,
      rateType,
      rate,
      supervisorId: kind === "worker" ? supervisorId : undefined,
      siteName: kind === "supervisor" ? str(body.siteName) || existing?.siteName : undefined,
      siteAddress: kind === "supervisor" ? str(body.siteAddress) || existing?.siteAddress : undefined,
    };

    if (body.clearFace === true || body.faceDescriptor === null) {
      clearEnrollment(next);
    } else if (body.faceDescriptor || body.faceDescriptors) {
      applyEnrollment(next, body.faceDescriptor, body.faceDescriptors, body.avatarPhoto);
    } else if (typeof body.avatarPhoto === "string" && body.avatarPhoto.startsWith("data:image/") && body.avatarPhoto.length < MAX_AVATAR_CHARS) {
      next.avatarPhoto = body.avatarPhoto;
    }

    if (kind === "supervisor") {
      const pass = str(body.passcode);
      if (pass) {
        if (pass.length < 4) throw new HttpError(400, "Supervisor passcode must be at least 4 characters");
        const { hash, salt } = await crypto.hash(pass);
        next.passHash = hash;
        next.passSalt = salt;
      } else if (!existing?.passHash) {
        throw new HttpError(400, "Set a sign-in passcode for the supervisor");
      }
      if (!next.siteName) throw new HttpError(400, "Assign the supervisor to a site");
    }

    if (existing) Object.assign(existing, next);
    else state.visionPeople.push(next);
    return ok({ personId: next.id, person: publicVisionPerson(next) });
  }

  if (method === "DELETE" && visionPersonMatch?.[1]) {
    requireCeo();
    const id = visionPersonMatch[1];
    const target = findVisionPerson(id);
    if (!target) throw new HttpError(404, "Person not found");
    removePhotos(state, [
      ...state.visionAttendance.filter((a) => a.workerId === id).flatMap((a) => [a.inPhotoId, a.outPhotoId]),
      ...state.visionOvertime
        .filter((o) => o.workerId === id)
        .flatMap((o) => [o.beforePhotoId, o.afterPhotoId, o.startFaceId, o.endFaceId]),
      ...state.visionCheckins.filter((c) => c.supervisorId === id).flatMap((c) => [c.sitePhotoId, c.facePhotoId]),
      ...state.visionReceipts.filter((r) => r.siteId === id).map((r) => r.photoId),
    ]);
    state.visionPeople = state.visionPeople.filter((p) => p.id !== id);
    for (const p of state.visionPeople) if (p.supervisorId === id) p.supervisorId = undefined;
    state.visionAttendance = state.visionAttendance.filter((a) => a.workerId !== id);
    state.visionOvertime = state.visionOvertime.filter((o) => o.workerId !== id);
    state.visionFinance = state.visionFinance.filter((f) => f.workerId !== id);
    state.visionNotes = state.visionNotes.filter((n) => n.workerId !== id && n.authorId !== id);
    state.visionCheckins = state.visionCheckins.filter((c) => c.supervisorId !== id);
    state.visionBom = state.visionBom.filter((b) => b.siteId !== id);
    state.visionReceipts = state.visionReceipts.filter((r) => r.siteId !== id);
    state.sessions = state.sessions.filter((s) => !(s.kind === "vision-supervisor" && s.personId === id));
    return ok();
  }

  /* ---------- ARC-VISION Site Budgets, BOM & Receipt Scanner ---------- */

  const siteBudgetMatch = /^\/api\/vision\/sites\/([\w-]+)\/budget$/.exec(pathname);
  if (method === "POST" && siteBudgetMatch) {
    requireCeo();
    const siteId = siteBudgetMatch[1];
    const site = state.visionPeople.find((p) => p.kind === "supervisor" && p.id === siteId);
    if (!site) throw new HttpError(404, "Project site not found");
    if (body.estimatedBudget !== undefined) {
      const est = num(body.estimatedBudget, 0);
      site.estimatedBudget = est > 0 ? Math.round(est * 100) / 100 : undefined;
    }
    if (body.budgetWarnPercent !== undefined) {
      const pct = Math.max(10, Math.min(100, Math.round(num(body.budgetWarnPercent, 80))));
      site.budgetWarnPercent = pct;
    }
    return ok();
  }

  if (method === "POST" && pathname === "/api/vision/bom/import") {
    requireCeo();
    const siteId = str(body.siteId);
    const site = state.visionPeople.find((p) => p.kind === "supervisor" && p.id === siteId);
    if (!site) throw new HttpError(404, "Project site not found");
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) throw new HttpError(400, "Provide at least one BOM material item to import");
    const mode = body.mode === "replace" ? "replace" : "append";
    const nowIso = new Date().toISOString();

    const parsed: VisionBomItem[] = [];
    for (const raw of rawItems) {
      const itemName = str(raw?.itemName);
      if (!itemName) continue;
      const estimatedQty = Math.max(0, num(raw?.estimatedQty, 0));
      const estimatedUnitCost = Math.max(0, num(raw?.estimatedUnitCost, 0));
      const explicitTotal = num(raw?.estimatedTotal, 0);
      const estimatedTotal =
        explicitTotal > 0
          ? Math.round(explicitTotal * 100) / 100
          : Math.round(estimatedQty * estimatedUnitCost * 100) / 100;
      parsed.push({
        id: `bom-${uid()}`,
        siteId,
        itemName,
        category: str(raw?.category, "General") || "General",
        unit: str(raw?.unit, "pcs") || "pcs",
        estimatedQty: Math.round(estimatedQty * 1000) / 1000,
        estimatedUnitCost: Math.round(estimatedUnitCost * 100) / 100,
        estimatedTotal,
        notes: str(raw?.notes) || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (parsed.length === 0) throw new HttpError(400, "No valid BOM items found in upload");

    if (mode === "replace") {
      state.visionBom = state.visionBom.filter((b) => b.siteId !== siteId);
    }
    state.visionBom.push(...parsed);

    if (body.estimatedBudget !== undefined) {
      const est = num(body.estimatedBudget, 0);
      site.estimatedBudget = est > 0 ? Math.round(est * 100) / 100 : undefined;
    }
    if (body.budgetWarnPercent !== undefined) {
      site.budgetWarnPercent = Math.max(10, Math.min(100, Math.round(num(body.budgetWarnPercent, 80))));
    }
    return ok({ importedCount: parsed.length });
  }

  if (method === "POST" && pathname === "/api/vision/bom") {
    requireCeo();
    const siteId = str(body.siteId);
    const site = state.visionPeople.find((p) => p.kind === "supervisor" && p.id === siteId);
    if (!site) throw new HttpError(404, "Project site not found");
    const itemName = str(body.itemName);
    if (!itemName) throw new HttpError(400, "Material item name is required");
    const estimatedQty = Math.max(0, num(body.estimatedQty, 0));
    const estimatedUnitCost = Math.max(0, num(body.estimatedUnitCost, 0));
    const explicitTotal = num(body.estimatedTotal, 0);
    const estimatedTotal =
      explicitTotal > 0
        ? Math.round(explicitTotal * 100) / 100
        : Math.round(estimatedQty * estimatedUnitCost * 100) / 100;
    const nowIso = new Date().toISOString();
    const item: VisionBomItem = {
      id: `bom-${uid()}`,
      siteId,
      itemName,
      category: str(body.category, "General") || "General",
      unit: str(body.unit, "pcs") || "pcs",
      estimatedQty: Math.round(estimatedQty * 1000) / 1000,
      estimatedUnitCost: Math.round(estimatedUnitCost * 100) / 100,
      estimatedTotal,
      notes: str(body.notes) || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.visionBom.push(item);
    return ok({ item });
  }

  const bomItemMatch = /^\/api\/vision\/bom\/([\w-]+)$/.exec(pathname);
  if (bomItemMatch && method === "PATCH") {
    requireCeo();
    const id = bomItemMatch[1];
    const item = state.visionBom.find((b) => b.id === id);
    if (!item) throw new HttpError(404, "BOM item not found");
    if (body.itemName !== undefined) {
      const nm = str(body.itemName);
      if (!nm) throw new HttpError(400, "Material item name is required");
      item.itemName = nm;
    }
    if (body.category !== undefined) item.category = str(body.category, "General") || "General";
    if (body.unit !== undefined) item.unit = str(body.unit, "pcs") || "pcs";
    if (body.estimatedQty !== undefined) item.estimatedQty = Math.round(Math.max(0, num(body.estimatedQty, 0)) * 1000) / 1000;
    if (body.estimatedUnitCost !== undefined) item.estimatedUnitCost = Math.round(Math.max(0, num(body.estimatedUnitCost, 0)) * 100) / 100;
    if (body.estimatedTotal !== undefined && num(body.estimatedTotal, 0) > 0) {
      item.estimatedTotal = Math.round(num(body.estimatedTotal, 0) * 100) / 100;
    } else {
      item.estimatedTotal = Math.round(item.estimatedQty * item.estimatedUnitCost * 100) / 100;
    }
    if (body.notes !== undefined) item.notes = str(body.notes) || undefined;
    item.updatedAt = new Date().toISOString();
    return ok({ item });
  }

  if (bomItemMatch && method === "DELETE") {
    requireCeo();
    const id = bomItemMatch[1];
    const idx = state.visionBom.findIndex((b) => b.id === id);
    if (idx === -1) throw new HttpError(404, "BOM item not found");
    state.visionBom.splice(idx, 1);
    return ok();
  }

  if (method === "POST" && pathname === "/api/vision/receipts") {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const siteId = s.kind === "vision-supervisor" ? s.personId : str(body.siteId);
    const site = state.visionPeople.find((p) => p.kind === "supervisor" && p.id === siteId);
    if (!site) throw new HttpError(404, "Project site not found");

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) throw new HttpError(400, "Add at least one receipt item");

    const siteBom = state.visionBom.filter((b) => b.siteId === siteId);
    const bomById = new Map(siteBom.map((b) => [b.id, b]));

    const items: VisionReceiptLine[] = [];
    for (const raw of rawItems) {
      const scannedName = str(raw?.scannedName);
      if (!scannedName) continue;
      const quantity = Math.max(0.001, num(raw?.quantity, 1));
      const unitPrice = Math.max(0, num(raw?.unitPrice, 0));
      const explicitLineTotal = num(raw?.lineTotal, 0);
      const lineTotal =
        explicitLineTotal > 0 ? Math.round(explicitLineTotal * 100) / 100 : Math.round(quantity * unitPrice * 100) / 100;
      const resolvedUnitPrice = unitPrice > 0 ? Math.round(unitPrice * 100) / 100 : Math.round((lineTotal / quantity) * 100) / 100;

      let matchedBomItemId: string | undefined;
      let matchedBomName: string | undefined;
      let matchScore: number | undefined;

      const explicitBomId = str(raw?.matchedBomItemId);
      if (explicitBomId === "__none__") {
        matchedBomItemId = undefined;
      } else if (explicitBomId && bomById.has(explicitBomId)) {
        const b = bomById.get(explicitBomId)!;
        matchedBomItemId = b.id;
        matchedBomName = b.itemName;
        matchScore = typeof raw?.matchScore === "number" ? raw.matchScore : 1;
      } else if (!explicitBomId) {
        const auto = matchReceiptItemToBom(scannedName, siteBom);
        if (auto) {
          matchedBomItemId = auto.item.id;
          matchedBomName = auto.item.itemName;
          matchScore = auto.score;
        }
      }

      items.push({
        id: `rl-${uid()}`,
        scannedName,
        quantity: Math.round(quantity * 1000) / 1000,
        unitPrice: resolvedUnitPrice,
        lineTotal,
        matchedBomItemId,
        matchedBomName,
        matchScore,
      });
    }
    if (items.length === 0) throw new HttpError(400, "No valid receipt items found");

    const totalAmount = Math.round(items.reduce((sum, l) => sum + l.lineTotal, 0) * 100) / 100;
    const photoId = body.photo ? putPhoto(state, body.photo) : undefined;
    const actor = s.kind === "ceo" ? state.ceo : findVisionPerson(s.personId);
    const receipt: VisionReceipt = {
      id: `rcpt-${uid()}`,
      siteId,
      date: isKey(body.date) ? body.date : todayIsoDate(),
      vendor: str(body.vendor, "Hardware Supplier") || "Hardware Supplier",
      receiptNo: str(body.receiptNo) || undefined,
      notes: str(body.notes) || undefined,
      items,
      totalAmount,
      photoId,
      rawOcrText: typeof body.rawOcrText === "string" ? body.rawOcrText.slice(0, 6000) : undefined,
      recordedBy: s.personId,
      recordedByName: actor?.name || (s.kind === "ceo" ? "Executive" : "Site Manager"),
      createdAt: new Date().toISOString(),
    };
    state.visionReceipts.unshift(receipt);
    return ok({ receipt });
  }

  const receiptMatch = /^\/api\/vision\/receipts\/([\w-]+)$/.exec(pathname);
  if (receiptMatch && method === "DELETE") {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const id = receiptMatch[1];
    const idx = state.visionReceipts.findIndex((r) => r.id === id);
    if (idx === -1) throw new HttpError(404, "Receipt not found");
    const target = state.visionReceipts[idx];
    if (s.kind === "vision-supervisor" && target.siteId !== s.personId) {
      throw new HttpError(403, "You can only delete receipts for your own site");
    }
    removePhotos(state, [target.photoId]);
    state.visionReceipts.splice(idx, 1);
    return ok();
  }

  if (method === "POST" && pathname === "/api/vision/payroll/release") {
    const s = requireSession();
    if (s.kind === "core-worker") throw new HttpError(403, "Site supervisor or executive access required");
    const weekEnd = str(body.weekEnd);
    if (!isKey(weekEnd) || weekEndFor(weekEnd) !== weekEnd) {
      throw new HttpError(400, "Payroll is released per Saturday payday");
    }
    if (isKey(body.today) && weekEnd > body.today) {
      throw new HttpError(409, "This payroll week has not reached its Saturday payday yet");
    }
    if (s.kind === "ceo" && body.siteId === "none") {
      throw new HttpError(400, "Select a specific site or All sites to release payroll");
    }
    const siteId =
      s.kind === "vision-supervisor"
        ? s.personId
        : body.siteId && body.siteId !== "all"
          ? str(body.siteId)
          : undefined;
    if (siteId && !state.visionPeople.some((p) => p.kind === "supervisor" && p.id === siteId)) {
      throw new HttpError(404, "Site supervisor not found");
    }
    if (state.visionReleases.some((r) => r.weekEnd === weekEnd && !r.siteId)) {
      throw new HttpError(409, "Payroll for this week was already released");
    }
    if (siteId && state.visionReleases.some((r) => r.weekEnd === weekEnd && r.siteId === siteId)) {
      throw new HttpError(409, "Payroll for this site was already released for this week");
    }

    // Compute payroll totals strictly server-side
    const targetPeople = siteId
      ? state.visionPeople.filter((p) => p.id === siteId || (p.kind === "worker" && p.supervisorId === siteId))
      : state.visionPeople;
    const computed = targetPeople.map((p) =>
      computePayroll(
        publicVisionPerson(p),
        weekEnd,
        { attendance: state.visionAttendance, overtime: state.visionOvertime, finance: state.visionFinance },
        state.settings,
      ),
    );
    const totalNet = Math.round(computed.reduce((sum, l) => sum + l.net, 0) * 100) / 100;
    const workerCount = computed.filter((l) => l.gross > 0).length;
    if (workerCount === 0) {
      throw new HttpError(400, "No earnings logged in this payroll scope to release");
    }

    const actor = s.kind === "ceo" ? state.ceo : findVisionPerson(s.personId);
    state.visionReleases.push({
      id: `pr-${uid()}`,
      weekEnd,
      siteId,
      releasedBy: s.personId,
      releasedByName: actor?.name || (s.kind === "ceo" ? "Executive" : "Site Manager"),
      releasedAt: new Date().toISOString(),
      totalNet,
      workerCount,
    });
    return ok();
  }

  throw new HttpError(404, `Unknown API route: ${method} ${pathname}`);
}
