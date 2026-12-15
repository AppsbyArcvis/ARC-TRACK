import { findSession, handleEngine, isPhotoAllowedForSession } from "../shared/engine.ts";
import type { EngineCrypto, EngineKind, EngineRequest, EngineResponse } from "../shared/engine.ts";
import { cloneSqliteStateForMutation, commitSqliteState, getSqlitePhoto, getSqliteState } from "./db.ts";
import {
  isPostgresConfigured,
  isSupabaseDatabase,
  pgGetAuthorizedPhoto,
  pgLoadState,
  pgPersistState,
  pgRunTransaction,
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

/** Executes an API request safely against PostgreSQL (advisory-locked transaction) or SQLite (serialized queue + clone). */
export async function executeEngineRequest(
  req: EngineRequest,
  crypto: EngineCrypto,
  opts: { readOnly: boolean; includePhotos: boolean },
): Promise<EngineResponse> {
  if (isPostgresConfigured()) {
    if (opts.readOnly) {
      const state = await pgLoadState(opts.includePhotos);
      return handleEngine(state, req, crypto, "postgres");
    }
    const { res, deletedStorageRefs } = await pgRunTransaction(async (client) => {
      const state = await pgLoadState(false, client);
      const out = await handleEngine(state, req, crypto, "postgres");
      let pruned: string[] = [];
      if (out.mutated) {
        const persisted = await pgPersistState(client, state);
        pruned = persisted.deletedStorageRefs;
      }
      return { res: out, deletedStorageRefs: pruned };
    });
    if (deletedStorageRefs.length > 0) {
      await deletePhotosFromSupabase(deletedStorageRefs);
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

  const run = async (): Promise<{ res: EngineResponse; deletedStorageRefs: string[] }> => {
    const draft = cloneSqliteStateForMutation();
    const res = await handleEngine(draft, req, crypto, "sqlite");
    let deletedStorageRefs: string[] = [];
    if (res.mutated) {
      if (isSupabaseStorageConfigured()) {
        const toUpload = Object.entries(draft.photos).filter(([, data]) => Boolean(data && !isSupabaseStorageRef(data)));
        for (let i = 0; i < toUpload.length; i += 5) {
          const batch = toUpload.slice(i, i + 5);
          await Promise.all(
            batch.map(async ([id, data]) => {
              try {
                draft.photos[id] = await uploadPhotoToSupabase(id, data);
              } catch (err) {
                console.warn(
                  `[ARC-TRACK] Supabase Storage upload failed for ${id}, keeping inline fallback:`,
                  err instanceof Error ? err.message : String(err),
                );
              }
            }),
          );
        }
      }
      const committed = commitSqliteState(draft);
      deletedStorageRefs = committed.deletedStorageRefs;
    }
    return { res, deletedStorageRefs };
  };
  const next = sqliteWriteQueue.then(run, run);
  sqliteWriteQueue = next.catch(() => {});
  const { res, deletedStorageRefs } = await next;
  if (deletedStorageRefs.length > 0) {
    await deletePhotosFromSupabase(deletedStorageRefs);
  }
  return res;
}

export async function loadAuthorizedPhoto(
  id: string,
  token: string | null,
): Promise<{ status: number; data?: string; error?: string }> {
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
  const data = getSqlitePhoto(id);
  if (!data) return { status: 404, error: "Photo not found" };
  if (isSupabaseStorageRef(data)) {
    const downloaded = await downloadPhotoFromSupabase(data);
    if (!downloaded) return { status: 404, error: "Photo not found" };
    return { status: 200, data: downloaded };
  }
  return { status: 200, data };
}
