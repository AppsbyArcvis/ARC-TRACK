import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SETTINGS,
  ceoAsCoreWorker,
  formatFaceTokenExpiry,
  isFaceTokenExpired,
  isFaceTokenId,
  nowMinutes,
  todayKey,
  type Bootstrap,
  type CeoProfile,
  type CoreWorker,
  type VaultSnapshot,
  type VisionPerson,
} from "./data";
import { clearVaultMirror, localApiFetch, readVaultMirror, saveVaultMirror } from "./localApi";

const TOKEN_KEY = "arc-track-session-token";
const WORKSPACE_KEY = "arc-track-ceo-workspace";

export type DbEngine = "postgres" | "sqlite" | "device";
export type DbProvider = "supabase" | "postgres" | "sqlite" | "device";
export type PhotoStorage = "supabase-storage" | "database" | "device";
export type CeoWorkspace = "all" | "core" | "vision";

let useLocalEngine: boolean | null = null;
let detectedServerEngine: DbEngine = "sqlite";
let detectedProvider: DbProvider = "sqlite";
let detectedPhotoStorage: PhotoStorage = "database";

async function detectEngine(): Promise<{ local: boolean; engine: DbEngine; provider: DbProvider; photoStorage: PhotoStorage }> {
  if (useLocalEngine !== null) {
    return {
      local: useLocalEngine,
      engine: useLocalEngine ? "device" : detectedServerEngine,
      provider: useLocalEngine ? "device" : detectedProvider,
      photoStorage: useLocalEngine ? "device" : detectedPhotoStorage,
    };
  }
  try {
    const probe = await fetch("/api/health", { cache: "no-store" });
    const ct = probe.headers.get("content-type") || "";
    const json = probe.ok && ct.includes("application/json") ? await probe.json() : null;
    if (json?.ok) {
      useLocalEngine = false;
      detectedServerEngine = json.engine === "postgres" ? "postgres" : "sqlite";
      detectedProvider =
        json.provider === "supabase"
          ? "supabase"
          : json.provider === "postgres"
            ? "postgres"
            : json.engine === "postgres"
              ? "postgres"
              : "sqlite";
      detectedPhotoStorage = json.photoStorage === "supabase-storage" ? "supabase-storage" : "database";
      return {
        local: false,
        engine: detectedServerEngine,
        provider: detectedProvider,
        photoStorage: detectedPhotoStorage,
      };
    }
  } catch {
    // static browser fallback
  }
  useLocalEngine = true;
  detectedServerEngine = "device";
  detectedProvider = "device";
  detectedPhotoStorage = "device";
  return { local: true, engine: "device", provider: "device", photoStorage: "device" };
}

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const { local } = await detectEngine();
  if (local) return localApiFetch<T>(path, opts, token);
  const res = await fetch(path, {
    ...opts,
    headers: {
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

const photoCache = new Map<string, Promise<string>>();

const EMPTY: Bootstrap = {
  engine: "sqlite",
  revision: 0,
  settings: DEFAULT_SETTINGS,
  session: null,
  ceo: null,
  core: { workers: [], attendance: [], journals: [], requests: [] },
  vision: { people: [], attendance: [], overtime: [], finance: [], notes: [], checkins: [], releases: [], bom: [], receipts: [] },
};

type Method = "POST" | "PUT" | "PATCH" | "DELETE";

interface Store extends Bootstrap {
  dbEngine: DbEngine;
  dbProvider: DbProvider;
  photoStorage: PhotoStorage;
  loading: boolean;
  error: string | null;
  ceoWorkspace: CeoWorkspace;
  setCeoWorkspace: (w: CeoWorkspace) => void;
  meHeader: { name: string; subtitle: string; kind: "ceo" | "supervisor" | "worker"; role?: CoreWorker["role"]; photo?: string } | null;
  meCoreWorker: CoreWorker | null;
  meVisionSupervisor: VisionPerson | null;
  coreWorkersById: Map<string, CoreWorker>;
  visionPeopleById: Map<string, VisionPerson>;
  visionWorkers: VisionPerson[];
  visionSupervisors: VisionPerson[];
  refresh: () => Promise<void>;
  call: <T = Bootstrap>(path: string, method?: Method, body?: Record<string, unknown>) => Promise<T & Bootstrap>;
  query: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
  photo: (id: string) => Promise<string>;
  signOut: () => Promise<void>;
  exportBackupJson: () => Promise<string>;
  importBackupJson: (rawJson: string, mode?: "replace" | "merge") => Promise<void>;
  factoryReset: (pin: string) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Bootstrap>(EMPTY);
  const [dbEngine, setDbEngine] = useState<DbEngine>("sqlite");
  const [dbProvider, setDbProvider] = useState<DbProvider>("sqlite");
  const [photoStorage, setPhotoStorage] = useState<PhotoStorage>("database");
  const [ceoWorkspace, setCeoWorkspaceState] = useState<CeoWorkspace>(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(WORKSPACE_KEY) : null;
    return saved === "core" || saved === "vision" || saved === "all" ? saved : "all";
  });
  const lastMirroredRevRef = useRef<number>(-1);

  const setCeoWorkspace = useCallback((w: CeoWorkspace) => {
    setCeoWorkspaceState(w);
    try {
      localStorage.setItem(WORKSPACE_KEY, w);
    } catch {
      // ignore storage errors
    }
  }, []);

  /**
   * Mirrors the raw server vault (including supervisor passHash/passSalt, without heavy photos)
   * into IndexedDB whenever CEO state mutates on non-PostgreSQL storage so ephemeral disks self-heal cleanly.
   */
  const syncMirrorIfCeo = useCallback((boot: Bootstrap) => {
    if (!boot.settings.initialized || boot.session?.kind !== "ceo" || boot.engine === "postgres") return;
    const rev = Number(boot.revision || 0);
    if (rev <= lastMirroredRevRef.current) return;
    lastMirroredRevRef.current = rev;
    void apiFetch<{ snapshot: VaultSnapshot }>("/api/sync/export?includePhotos=0")
      .then((res) => saveVaultMirror(res.snapshot))
      .catch(() => {});
  }, []);

  const apply = useCallback(
    (res: Partial<Bootstrap> & { token?: string }) => {
      if (res.token) localStorage.setItem(TOKEN_KEY, res.token);
      if (!res.settings) return;
      if (!res.session) localStorage.removeItem(TOKEN_KEY);
      if (res.engine === "postgres" || res.engine === "sqlite" || res.engine === "device") {
        setDbEngine(res.engine);
      }
      const next: Bootstrap = {
        ...EMPTY,
        ...res,
        settings: { ...DEFAULT_SETTINGS, ...res.settings },
        core: { ...EMPTY.core, ...(res.core || {}) },
        vision: { ...EMPTY.vision, ...(res.vision || {}) },
      };
      setData(next);
      syncMirrorIfCeo(next);
    },
    [syncMirrorIfCeo],
  );

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const { engine, provider, photoStorage: ps } = await detectEngine();
      setDbEngine(engine);
      setDbProvider(provider);
      setPhotoStorage(ps);
      let boot = await apiFetch<Bootstrap>("/api/bootstrap");

      if (boot.engine !== "postgres") {
        const mirror = await readVaultMirror().catch(() => null);
        const hasValidMirror = Boolean(mirror?.settings?.initialized && mirror?.ceoAuth?.hash);
        const shouldHealBlank = !boot.settings.initialized && hasValidMirror;
        const shouldHealNewer = boot.settings.initialized && hasValidMirror && Number(mirror!.revision || 0) > Number(boot.revision || 0);

        if ((shouldHealBlank || shouldHealNewer) && mirror) {
          try {
            const restored = await apiFetch<Bootstrap>("/api/sync/restore", {
              method: "POST",
              body: JSON.stringify({
                snapshot: mirror,
                restoreSession: boot.session ?? undefined,
              }),
            });
            boot = restored;
          } catch {
            // Proceed with current server state if mirror belongs to another workspace
          }
        }
      }

      apply(boot);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect to ARC-TRACK database");
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const exportBackupJson = useCallback(async () => {
    const res = await apiFetch<{ snapshot: VaultSnapshot }>("/api/sync/export");
    const light = { ...res.snapshot };
    delete light.photos;
    await saveVaultMirror(light);
    return JSON.stringify(res.snapshot, null, 2);
  }, []);

  const importBackupJson = useCallback(
    async (rawJson: string, mode: "replace" | "merge" = "replace") => {
      const parsed = JSON.parse(rawJson) as { snapshot?: VaultSnapshot; vault?: VaultSnapshot } & Record<string, unknown>;
      const snapshot = (parsed.snapshot ?? parsed.vault ?? parsed) as VaultSnapshot & Record<string, unknown>;
      const valid =
        Boolean(snapshot?.settings) &&
        (snapshot?.format === "arc-track-v1" || Boolean(snapshot?.core) || Boolean(snapshot?.workers) || Boolean(snapshot?.people));
      if (!valid) {
        throw new Error("Invalid ARC-TRACK, ARC-CORE, or ARC-VISION backup file format");
      }
      const res = await apiFetch<Bootstrap>("/api/sync/restore", {
        method: "POST",
        body: JSON.stringify({ snapshot, mode }),
      });
      photoCache.clear();
      lastMirroredRevRef.current = -1;
      apply(res);
    },
    [apply],
  );

  const factoryReset = useCallback(
    async (pin: string) => {
      const res = await apiFetch<Bootstrap>("/api/admin/factory-reset", {
        method: "POST",
        body: JSON.stringify({ pin }),
      });
      await clearVaultMirror();
      localStorage.removeItem(TOKEN_KEY);
      photoCache.clear();
      lastMirroredRevRef.current = -1;
      apply(res);
    },
    [apply],
  );

  const value = useMemo<Store>(() => {
    const coreWorkersById = new Map<string, CoreWorker>();
    if (data.ceo) coreWorkersById.set(data.ceo.id, ceoAsCoreWorker(data.ceo));
    for (const w of data.core.workers) coreWorkersById.set(w.id, w);

    const visionPeopleById = new Map<string, VisionPerson>();
    for (const p of data.vision.people) visionPeopleById.set(p.id, p);

    const visionWorkers = data.vision.people.filter((p) => p.kind === "worker").sort((a, b) => a.name.localeCompare(b.name));
    const visionSupervisors = data.vision.people
      .filter((p) => p.kind === "supervisor")
      .sort((a, b) => a.name.localeCompare(b.name));

    const meCoreWorker =
      data.session?.kind === "core-worker"
        ? coreWorkersById.get(data.session.personId) ?? null
        : data.session?.kind === "ceo" && data.ceo
          ? ceoAsCoreWorker(data.ceo)
          : null;

    const meVisionSupervisor =
      data.session?.kind === "vision-supervisor" ? visionPeopleById.get(data.session.personId) ?? null : null;

    const meHeader: Store["meHeader"] =
      data.session?.kind === "ceo" && data.ceo
        ? {
            name: data.ceo.name,
            subtitle: `${data.ceo.employeeNo} · ${data.ceo.position}`,
            kind: "ceo",
            photo: data.ceo.avatarPhoto,
          }
        : data.session?.kind === "core-worker" && meCoreWorker
          ? {
              name: meCoreWorker.name,
              subtitle: `${meCoreWorker.employeeNo} · ${meCoreWorker.position}`,
              kind: "worker",
              role: meCoreWorker.role,
              photo: meCoreWorker.avatarPhoto,
            }
          : data.session?.kind === "vision-supervisor" && meVisionSupervisor
            ? {
                name: meVisionSupervisor.name,
                subtitle: `${meVisionSupervisor.employeeNo} · ${meVisionSupervisor.siteName || meVisionSupervisor.role}`,
                kind: "supervisor",
                photo: meVisionSupervisor.avatarPhoto,
              }
            : null;

    return {
      ...data,
      dbEngine: data.engine ?? dbEngine,
      dbProvider,
      photoStorage,
      loading,
      error,
      ceoWorkspace,
      setCeoWorkspace,
      meHeader,
      meCoreWorker,
      meVisionSupervisor,
      coreWorkersById,
      visionPeopleById,
      visionWorkers,
      visionSupervisors,
      refresh,
      call: async (path, method = "POST", body = {}) => {
        const res = await apiFetch<Bootstrap & { token?: string }>(path, {
          method,
          body: JSON.stringify({ today: todayKey(), nowMinutes: nowMinutes(), ...body }),
        });
        apply(res);
        return res as never;
      },
      query: (path, body) => apiFetch(path, { method: "POST", body: JSON.stringify({ today: todayKey(), ...body }) }),
      photo: (id) => {
        if (id.startsWith("data:image/")) return Promise.resolve(id);
        let p = photoCache.get(id);
        if (!p) {
          p = apiFetch<{ data: string }>(`/api/photos/${encodeURIComponent(id)}`).then((r) => r.data);
          p.catch(() => photoCache.delete(id));
          photoCache.set(id, p);
        }
        return p;
      },
      signOut: async () => {
        const res = await apiFetch<Bootstrap>("/api/auth/logout", { method: "POST", body: "{}" }).catch(() => null);
        localStorage.removeItem(TOKEN_KEY);
        if (res) apply(res);
        else setData((d) => ({ ...EMPTY, engine: d.engine, settings: d.settings }));
      },
      exportBackupJson,
      importBackupJson,
      factoryReset,
    };
  }, [data, dbEngine, dbProvider, photoStorage, loading, error, ceoWorkspace, setCeoWorkspace, refresh, apply, exportBackupJson, importBackupJson, factoryReset]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside provider");
  return s;
}

/** Lazily loads a stored proof photo by id with expired face-token detection. */
export function usePhotoState(id: string | undefined): {
  src: string;
  loading: boolean;
  expired: boolean;
  expiresLabel: string | null;
} {
  const { photo } = useStore();
  const isInline = Boolean(id && id.startsWith("data:image/"));
  const preExpired = Boolean(id && !isInline && isFaceTokenExpired(id));
  const expiresLabel = id && isFaceTokenId(id) ? formatFaceTokenExpiry(id) : null;
  const [state, setState] = useState<{ src: string; loading: boolean; expired: boolean }>(() => ({
    src: isInline && id ? id : "",
    loading: Boolean(id && !isInline && !preExpired),
    expired: preExpired,
  }));

  useEffect(() => {
    if (!id) {
      setState({ src: "", loading: false, expired: false });
      return;
    }
    if (id.startsWith("data:image/")) {
      setState({ src: id, loading: false, expired: false });
      return;
    }
    if (isFaceTokenExpired(id)) {
      setState({ src: "", loading: false, expired: true });
      return;
    }
    let alive = true;
    setState({ src: "", loading: true, expired: false });
    photo(id)
      .then((d) => alive && setState({ src: d, loading: false, expired: false }))
      .catch((err) => {
        if (!alive) return;
        const msg = err instanceof Error ? err.message : "";
        const expired = isFaceTokenId(id) && (/expired|410|not found/i.test(msg) || isFaceTokenExpired(id));
        setState({ src: "", loading: false, expired });
      });
    return () => {
      alive = false;
    };
  }, [id, photo]);

  return { ...state, expiresLabel };
}

/** Lazily loads a stored proof photo by id (or returns inline data URL directly). */
export function usePhoto(id: string | undefined) {
  return usePhotoState(id).src;
}
