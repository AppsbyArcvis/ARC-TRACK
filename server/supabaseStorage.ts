/**
 * Supabase Storage REST API adapter for private ARC-TRACK audit proof photos
 * (biometric clock-in portraits, arrival/checkout shots, supervisor site photos,
 * and before/after overtime proof) using Node 22 built-in fetch with zero extra packages.
 */

export const SUPABASE_STORAGE_REF_PREFIX = "supabase-storage:";

const verifiedBuckets = new Set<string>();
const bucketInFlight = new Map<string, Promise<void>>();

function resolveConfig(): { url: string; key: string; bucket: string } | null {
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || "arc-track-photos").trim() || "arc-track-photos";
  if (!url || !key) return null;
  return { url, key, bucket };
}

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(resolveConfig());
}

export function getSupabaseBucketName(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || "arc-track-photos").trim() || "arc-track-photos";
}

export function isSupabaseStorageRef(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(SUPABASE_STORAGE_REF_PREFIX);
}

export function buildSupabaseStorageRef(bucket: string, objectPath: string): string {
  return `${SUPABASE_STORAGE_REF_PREFIX}${bucket}/${objectPath}`;
}

export function parseSupabaseStorageRef(ref: string): { bucket: string; objectPath: string } | null {
  if (!isSupabaseStorageRef(ref)) return null;
  const raw = ref.slice(SUPABASE_STORAGE_REF_PREFIX.length);
  const slashIdx = raw.indexOf("/");
  if (slashIdx <= 0 || slashIdx >= raw.length - 1) return null;
  const bucket = raw.slice(0, slashIdx).trim();
  const objectPath = raw.slice(slashIdx + 1).trim();
  if (!bucket || !objectPath) return null;
  return { bucket, objectPath };
}

function encodeObjectPath(objectPath: string): string {
  return objectPath
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function authHeaders(key: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...extra,
  };
}

export async function ensureSupabaseBucket(): Promise<void> {
  const cfg = resolveConfig();
  if (!cfg) throw new Error("Supabase Storage is not configured (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY)");

  const cacheKey = `${cfg.url}::${cfg.bucket}`;
  if (verifiedBuckets.has(cacheKey)) return;
  const pending = bucketInFlight.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    try {
      const checkRes = await fetch(`${cfg.url}/storage/v1/bucket/${encodeURIComponent(cfg.bucket)}`, {
        method: "GET",
        headers: authHeaders(cfg.key),
      });
      if (checkRes.ok) {
        verifiedBuckets.add(cacheKey);
        return;
      }
      if (checkRes.status !== 400 && checkRes.status !== 404) {
        const msg = await checkRes.text().catch(() => "");
        throw new Error(`Supabase bucket check failed (${checkRes.status}): ${msg}`);
      }

      const createRes = await fetch(`${cfg.url}/storage/v1/bucket`, {
        method: "POST",
        headers: authHeaders(cfg.key, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          id: cfg.bucket,
          name: cfg.bucket,
          public: false,
          file_size_limit: 5242880,
          allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
        }),
      });
      if (!createRes.ok && createRes.status !== 409) {
        const msg = await createRes.text().catch(() => "");
        throw new Error(`Supabase bucket create failed (${createRes.status}): ${msg}`);
      }
      verifiedBuckets.add(cacheKey);
    } finally {
      bucketInFlight.delete(cacheKey);
    }
  })();

  bucketInFlight.set(cacheKey, task);
  return task;
}

export async function uploadPhotoToSupabase(id: string, dataUrl: string): Promise<string> {
  const cfg = resolveConfig();
  if (!cfg) throw new Error("Supabase Storage is not configured");

  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i.exec(dataUrl);
  if (!match) {
    throw new Error("Unsupported photo encoding for Supabase Storage upload");
  }
  const rawMime = match[1].toLowerCase();
  const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const bytes = Buffer.from(match[2], "base64");

  await ensureSupabaseBucket();

  const objectPath = encodeObjectPath(id);
  const res = await fetch(`${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${objectPath}`, {
    method: "POST",
    headers: authHeaders(cfg.key, {
      "Content-Type": mime,
      "x-upsert": "true",
    }),
    body: bytes,
  });

  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`Supabase Storage upload failed (${res.status}): ${msg}`);
  }

  return buildSupabaseStorageRef(cfg.bucket, id);
}

export async function downloadPhotoFromSupabase(ref: string): Promise<string | null> {
  const cfg = resolveConfig();
  const parsed = parseSupabaseStorageRef(ref);
  if (!cfg || !parsed) return null;

  const res = await fetch(
    `${cfg.url}/storage/v1/object/${encodeURIComponent(parsed.bucket)}/${encodeObjectPath(parsed.objectPath)}`,
    {
      method: "GET",
      headers: authHeaders(cfg.key),
    },
  );

  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`Supabase Storage download failed (${res.status}): ${msg}`);
  }

  const rawContentType = res.headers.get("content-type") || "image/jpeg";
  const mime = rawContentType.split(";")[0]?.trim() || "image/jpeg";
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${mime};base64,${buf.toString("base64")}`;
}

export async function deletePhotosFromSupabase(refs: string[]): Promise<void> {
  const cfg = resolveConfig();
  if (!cfg || refs.length === 0) return;

  const byBucket = new Map<string, Set<string>>();
  for (const ref of refs) {
    const parsed = parseSupabaseStorageRef(ref);
    if (!parsed) continue;
    let set = byBucket.get(parsed.bucket);
    if (!set) {
      set = new Set();
      byBucket.set(parsed.bucket, set);
    }
    set.add(parsed.objectPath);
  }

  for (const [bucket, pathSet] of byBucket.entries()) {
    const allPaths = [...pathSet];
    for (let i = 0; i < allPaths.length; i += 100) {
      const chunk = allPaths.slice(i, i + 100);
      try {
        const res = await fetch(`${cfg.url}/storage/v1/object/${encodeURIComponent(bucket)}`, {
          method: "DELETE",
          headers: authHeaders(cfg.key, { "Content-Type": "application/json" }),
          body: JSON.stringify({ prefixes: chunk }),
        });
        if (!res.ok && res.status !== 404) {
          const msg = await res.text().catch(() => "");
          console.warn(`[ARC-TRACK] Supabase Storage delete warning (${res.status}): ${msg}`);
        }
      } catch (err) {
        console.warn("[ARC-TRACK] Supabase Storage delete error:", err instanceof Error ? err.message : String(err));
      }
    }
  }
}
