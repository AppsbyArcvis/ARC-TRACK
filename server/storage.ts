import { findSession, handleEngine, isPhotoAllowedForSession } from "../shared/engine.ts";
import type { EngineCrypto, EngineKind, EngineRequest, EngineResponse } from "../shared/engine.ts";
import { isFaceTokenExpired } from "../shared/model.ts";
import {
  invalidateCachedPhotos,
  invalidatePgStateCache,
  photoLruCache,
} from "./cache.ts";
import {
  cloneSqliteStateForMutation,
  commitSqliteState,
  getSqlitePhoto,
  getSqliteState,
  purgeSqliteExpiredData,
  updateSqlitePhotoData,
} from "./db.ts";
import {
  enqueueBackgroundJob,
  recordDeletedStorageObjects,
  recordOffloadedPhoto,
  registerMaintenanceHandler,
  type MaintenanceSummary,
} from "./jobs.ts";
import {
  isPostgresConfigured,
  isSupabaseDatabase,
  pgGetAuthorizedPhoto,
  pgLoadState,
  pgLoadStateCached,
  pgPersistState,
  pgPurgeExpiredData,
  pgRunTransaction,
  pgUpdatePhotoStorageRef,
  snapshotPgStateFingerprints,
} from "./postgres.ts";
import {
  deletePhotosFromSupabase,
  downloadPhotoFromSupabase,
  isSupabaseStorageConfigured,
  isSupabaseStorageRef,
  uploadPhotoToSupabase,
} from "./supabaseStorage.ts";

let sqliteWriteQueue: Promise<unknown> = Promise.resolve();

export type DbProvider = "supabase" | "postgres" | "sqlite";
export type PhotoStorageKind = "supabase-storage" | "database";

export function activeEngineName(): Extract<EngineKind, "postgres" | "sqlite"> {
  return isPostgresConfigured() ? "postgres" : "sqlite";
}

export function activeDbProvider(): DbProvider {
  if (!isPostgresConfigured()) return "sqlite";
  return isSupabaseDatabase() ? "supabase" : "postgres";
}

export function activePhotoStorage(): PhotoStorageKind {
  return isSupabaseStorageConfigured() ? "supabase-storage" : "database";
}

function schedulePhotoOffloads(
  photos: [string, string][],
  onUploaded: (id: string, ref: string) => Promise<void> | void,
): void {
  if (!isSupabaseStorageConfigured() || photos.length === 0) return;
  for (const [id, dataUrl] of photos) {
    if (!dataUrl || isSupabaseStorageRef(dataUrl)) continue;
    enqueueBackgroundJob("photo-offload", id, async () => {
      const ref = await uploadPhotoToSupabase(id, dataUrl);
      await onUploaded(id, ref);
      recordOffloadedPhoto();
    });
  }
}

function schedulePhotoDeletes(refs: string[]): void {
  if (refs.length === 0) return;
  enqueueBackgroundJob("photo-delete", `${refs.length} objects`, async () => {
    await deletePhotosFromSupabase(refs);
    recordDeletedStorageObjects(refs.length);
  });
}

registerMaintenanceHandler(async (): Promise<MaintenanceSummary> => {
  const ranAt = new Date().toISOString();
  if (isPostgresConfigured()) {
    const res = await pgPurgeExpiredData(Date.now());
    if (res.deletedStorageRefs.length > 0) {
      schedulePhotoDeletes(res.deletedStorageRefs);
    }
    return {
      purgedFaceTokens: res.purgedFaceTokens,
      prunedSessions: res.prunedSessions,
      deletedStorageObjects: res.deletedStorageRefs.length,
      ranAt,
    };
  }
  const res = purgeSqliteExpiredData(Date.now());
  invalidateCachedPhotos(res.purgedIds);
  if (res.deletedStorageRefs.length > 0) {
    schedulePhotoDeletes(res.deletedStorageRefs);
  }
  return {
    purgedFaceTokens: res.purgedFaceTokens,
    prunedSessions: res.prunedSessions,
    deletedStorageObjects: res.deletedStorageRefs.length,
    ranAt,
  };
});

/** Executes an API request safely against PostgreSQL (cached reads + diff-only transactions) or SQLite. */
export async function executeEngineRequest(
  req: EngineRequest,
  crypto: EngineCrypto,
  opts: { readOnly: boolean; includePhotos: boolean },
): Promise<EngineResponse> {
  if (isPostgresConfigured()) {
    if (opts.readOnly) {
      const state = opts.includePhotos ? await pgLoadState(true) : await pgLoadStateCached();
      return handleEngine(state, req, crypto, "postgres");
    }
    const { res, deletedStorageRefs, pendingPhotoUploads, removedPhotoIds } = await pgRunTransaction(async (client) => {
      const state = await pgLoadState(false, client);
      const before = snapshotPgStateFingerprints(state);
      const out = await handleEngine(state, req, crypto, "postgres");
      let pruned: string[] = [];
      let uploads: [string, string][] = [];
      let removed: string[] = [];
      if (out.mutated) {
        const persisted = await pgPersistState(client, state, before);
        pruned = persisted.deletedStorageRefs;
        uploads = persisted.pendingPhotoUploads;
        removed = persisted.removedPhotoIds;
      }
      return { res: out, deletedStorageRefs: pruned, pendingPhotoUploads: uploads, removedPhotoIds: removed };
    });

    if (res.mutated) {
      invalidatePgStateCache();
      if (removedPhotoIds.length > 0) invalidateCachedPhotos(removedPhotoIds);
      if (deletedStorageRefs.length > 0) schedulePhotoDeletes(deletedStorageRefs);
      if (pendingPhotoUploads.length > 0) {
        schedulePhotoOffloads(pendingPhotoUploads, (id, ref) => pgUpdatePhotoStorageRef(id, ref));
      }
    }
    return res;
  }

  if (opts.readOnly) {
    const state = getSqliteState();
    if (opts.includePhotos) {
      const hydrated = { ...state, photos: { ...state.photos } };
      const refs = Object.entries(hydrated.photos).filter(([, v]) => isSupabaseStorageRef(v));
      for (let i = 0; i < refs.length; i += 8) {
        const batch = refs.slice(i, i + 8);
        await Promise.all(
          batch.map(async ([id, ref]) => {
            try {
              const dataUrl = await downloadPhotoFromSupabase(ref);
              if (dataUrl) hydrated.photos[id] = dataUrl;
              else delete hydrated.photos[id];
            } catch (err) {
              console.warn(`[ARC-TRACK] Failed to hydrate SQLite photo ${id}:`, err instanceof Error ? err.message : String(err));
              delete hydrated.photos[id];
            }
          }),
        );
      }
      return handleEngine(hydrated, req, crypto, "sqlite");
    }
    return handleEngine(state, req, crypto, "sqlite");
  }

  const run = async (): Promise<{
    res: EngineResponse;
    deletedStorageRefs: string[];
    newPhotos: [string, string][];
    removedPhotoIds: string[];
  }> => {
    const draft = cloneSqliteStateForMutation();
    const res = await handleEngine(draft, req, crypto, "sqlite");
    let deletedStorageRefs: string[] = [];
    let newPhotos: [string, string][] = [];
    let removedPhotoIds: string[] = [];
    if (res.mutated) {
      const committed = commitSqliteState(draft);
      deletedStorageRefs = committed.deletedStorageRefs;
      newPhotos = committed.newPhotos;
      removedPhotoIds = committed.removedPhotoIds;
    }
    return { res, deletedStorageRefs, newPhotos, removedPhotoIds };
  };
  const next = sqliteWriteQueue.then(run, run);
  sqliteWriteQueue = next.catch(() => {});
  const { res, deletedStorageRefs, newPhotos, removedPhotoIds } = await next;
  if (removedPhotoIds.length > 0) invalidateCachedPhotos(removedPhotoIds);
  if (deletedStorageRefs.length > 0) schedulePhotoDeletes(deletedStorageRefs);
  if (newPhotos.length > 0) {
    schedulePhotoOffloads(newPhotos, (id, ref) => updateSqlitePhotoData(id, ref));
  }
  return res;
}

export async function isCeoSessionToken(token: string | null): Promise<boolean> {
  if (!token) return false;
  const state = isPostgresConfigured() ? await pgLoadStateCached() : getSqliteState();
  const session = findSession(state, token);
  return session?.kind === "ceo";
}

export async function loadAuthorizedPhoto(
  id: string,
  token: string | null,
): Promise<{ status: number; data?: string; expiresAt?: string; expired?: boolean; error?: string }> {
  if (isPostgresConfigured()) {
    return pgGetAuthorizedPhoto(id, token);
  }
  if (!token) return { status: 401, error: "Your session expired. Sign in again." };
  const s = getSqliteState();
  const session = findSession(s, token);
  if (!session) return { status: 401, error: "Your session expired. Sign in again." };
  if (!isPhotoAllowedForSession(s, session, id)) {
    return { status: 403, error: "You do not have access to this verification photo" };
  }
  if (isFaceTokenExpired(id, s.photoExpiry[id])) {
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

  const row = getSqlitePhoto(id);
  if (!row) return { status: 404, error: "Photo not found" };
  if (isFaceTokenExpired(id, row.expiresAt)) {
    return { status: 410, expired: true, error: "Face verification token expired at end of month" };
  }
  if (isSupabaseStorageRef(row.data)) {
    const downloaded = await downloadPhotoFromSupabase(row.data);
    if (!downloaded) return { status: 404, error: "Photo not found" };
    photoLruCache.set(id, { data: downloaded, expiresAt: row.expiresAt }, downloaded.length);
    return { status: 200, data: downloaded, expiresAt: row.expiresAt };
  }
  const inlineData = String(row.data);
  photoLruCache.set(id, { data: inlineData, expiresAt: row.expiresAt }, inlineData.length);
  return { status: 200, data: inlineData, expiresAt: row.expiresAt };
}
