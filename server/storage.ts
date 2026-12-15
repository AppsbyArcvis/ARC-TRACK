import { findSession, handleEngine, isPhotoAllowedForSession } from "../shared/engine.ts";
import type { EngineCrypto, EngineKind, EngineRequest, EngineResponse } from "../shared/engine.ts";
import { cloneSqliteStateForMutation, commitSqliteState, getSqlitePhoto, getSqliteState } from "./db.ts";
import { isPostgresConfigured, pgGetAuthorizedPhoto, pgLoadState, pgPersistState, pgRunTransaction } from "./postgres.ts";

let sqliteWriteQueue: Promise<unknown> = Promise.resolve();

export function activeEngineName(): Extract<EngineKind, "postgres" | "sqlite"> {
  return isPostgresConfigured() ? "postgres" : "sqlite";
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
    return pgRunTransaction(async (client) => {
      const state = await pgLoadState(false, client);
      const res = await handleEngine(state, req, crypto, "postgres");
      if (res.mutated) await pgPersistState(client, state);
      return res;
    });
  }

  if (opts.readOnly) {
    const state = getSqliteState();
    return handleEngine(state, req, crypto, "sqlite");
  }

  const run = async () => {
    const draft = cloneSqliteStateForMutation();
    const res = await handleEngine(draft, req, crypto, "sqlite");
    if (res.mutated) commitSqliteState(draft);
    return res;
  };
  const next = sqliteWriteQueue.then(run, run);
  sqliteWriteQueue = next.catch(() => {});
  return next;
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
  return { status: 200, data };
}
