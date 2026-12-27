import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { HttpError } from "../shared/engine.ts";
import type { EngineCrypto } from "../shared/engine.ts";
import { generateBadgeSecret, generateSessionToken, hashSecret, verifySecret } from "./auth.ts";
import { getCacheStats } from "./cache.ts";
import { generateAppIconPng } from "./icons.ts";
import { getJobStats, runMaintenanceSweepNow } from "./jobs.ts";
import {
  activeDbProvider,
  activeEngineName,
  activePhotoStorage,
  executeEngineRequest,
  isCeoSessionToken,
  loadAuthorizedPhoto,
} from "./storage.ts";

const MAX_BODY_BYTES = 20 * 1024 * 1024;
const MIN_COMPRESS_BYTES = 1024;

const nodeCrypto: EngineCrypto = {
  hash: async (secret) => hashSecret(secret),
  verify: async (secret, hash, salt) => verifySecret(secret, hash, salt),
  token: generateSessionToken,
  badge: generateBadgeSecret,
};

function pickEncoding(req: IncomingMessage): "br" | "gzip" | null {
  const accept = String(req.headers["accept-encoding"] || "").toLowerCase();
  if (accept.includes("br")) return "br";
  if (accept.includes("gzip")) return "gzip";
  return null;
}

function sendJson(req: IncomingMessage, res: ServerResponse, status: number, payload: unknown) {
  const raw = Buffer.from(JSON.stringify(payload), "utf-8");
  const enc = raw.length >= MIN_COMPRESS_BYTES ? pickEncoding(req) : null;
  if (enc === "br") {
    const out = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } });
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Encoding": "br",
      "Content-Length": out.length,
      Vary: "Accept-Encoding",
    });
    res.end(out);
    return;
  }
  if (enc === "gzip") {
    const out = zlib.gzipSync(raw, { level: 6 });
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Encoding": "gzip",
      "Content-Length": out.length,
      Vary: "Accept-Encoding",
    });
    res.end(out);
    return;
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": raw.length,
  });
  res.end(raw);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
      } catch {
        reject(new HttpError(400, "Invalid JSON payload"));
      }
    });
    req.on("error", reject);
  });
}

function bearer(req: IncomingMessage): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
  return m ? m[1].trim() : null;
}

const READ_ONLY_POST_PATHS = new Set([
  "/api/auth/verify-ceo-pin",
  "/api/core/verify-badge",
  "/api/vision/supervisor-verify",
  "/api/vision/badge/verify",
]);

/** Serves generated PWA icons and the on-device face recognition model weights. */
export function servePwaOrModelAsset(req: IncomingMessage, res: ServerResponse): boolean {
  const rawUrl = req.url || "/";
  const pathname = rawUrl.split("?")[0];
  if (pathname.endsWith("/icon-192.png") || pathname.endsWith("/icon-512.png")) {
    const png = generateAppIconPng(pathname.includes("192") ? 192 : 512);
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "public, max-age=604800" });
    if (req.method === "HEAD") res.end();
    else res.end(png);
    return true;
  }
  if (!pathname.startsWith("/face-models/")) return false;
  const filename = path.basename(pathname);
  if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) {
    res.writeHead(400);
    res.end("Bad file name");
    return true;
  }
  const nodeModelPath = path.join(path.resolve(process.cwd(), "node_modules/@vladmandic/face-api/model"), filename);
  const distModelPath = path.join(path.resolve(process.cwd(), "dist/face-models"), filename);
  const fullPath = fs.existsSync(nodeModelPath) ? nodeModelPath : distModelPath;
  if (!fs.existsSync(fullPath)) {
    res.writeHead(404);
    res.end("Model asset not found");
    return true;
  }
  const stat = fs.statSync(fullPath);
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const cacheControl = "public, max-age=31536000, immutable";
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag, "Cache-Control": cacheControl, Vary: "Accept-Encoding" });
    res.end();
    return true;
  }
  const isJson = filename.endsWith(".json");
  const enc = isJson && stat.size >= MIN_COMPRESS_BYTES ? pickEncoding(req) : null;
  const headers: Record<string, string | number> = {
    "Content-Type": isJson ? "application/json; charset=utf-8" : "application/octet-stream",
    "Cache-Control": cacheControl,
    ETag: etag,
    Vary: "Accept-Encoding",
  };
  if (req.method === "HEAD") {
    if (enc) headers["Content-Encoding"] = enc;
    else headers["Content-Length"] = stat.size;
    res.writeHead(200, headers);
    res.end();
    return true;
  }
  const stream = fs.createReadStream(fullPath);
  if (enc === "br") {
    headers["Content-Encoding"] = "br";
    res.writeHead(200, headers);
    stream.pipe(zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })).pipe(res);
    return true;
  }
  if (enc === "gzip") {
    headers["Content-Encoding"] = "gzip";
    res.writeHead(200, headers);
    stream.pipe(zlib.createGzip({ level: 6 })).pipe(res);
    return true;
  }
  headers["Content-Length"] = stat.size;
  res.writeHead(200, headers);
  stream.pipe(res);
  return true;
}

export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const rawUrl = req.url || "/";
  if (servePwaOrModelAsset(req, res)) return true;
  const url = new URL(rawUrl, "http://localhost");
  const pathname = url.pathname;
  if (!pathname.startsWith("/api/")) return false;
  const method = (req.method || "GET").toUpperCase();

  try {
    const engine = activeEngineName();
    if ((method === "GET" || method === "HEAD") && pathname === "/api/health") {
      if (method === "HEAD") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end();
        return true;
      }
      sendJson(req, res, 200, {
        ok: true,
        engine,
        provider: activeDbProvider(),
        photoStorage: activePhotoStorage(),
        cache: getCacheStats(),
        jobs: getJobStats(),
      });
      return true;
    }

    const token = bearer(req);
    if (method === "POST" && pathname === "/api/admin/maintenance") {
      if (!(await isCeoSessionToken(token))) {
        sendJson(req, res, 403, { error: "Administrator access required" });
        return true;
      }
      const summary = await runMaintenanceSweepNow();
      sendJson(req, res, 200, { ok: true, maintenance: summary, cache: getCacheStats(), jobs: getJobStats() });
      return true;
    }

    const photoMatch = /^\/api\/photos\/([\w-]+)$/.exec(pathname);
    if (method === "GET" && photoMatch) {
      const photoId = photoMatch[1];
      const photoRes = await loadAuthorizedPhoto(photoId, token);
      if (photoRes.status !== 200) {
        sendJson(req, res, photoRes.status, {
          error: photoRes.error || "Photo error",
          ...(photoRes.expired ? { expired: true } : {}),
        });
        return true;
      }
      const etag = `W/"photo-${photoId}-${photoRes.data?.length ?? 0}"`;
      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, { ETag: etag, "Cache-Control": "private, max-age=3600" });
        res.end();
        return true;
      }
      const payload = Buffer.from(
        JSON.stringify({ data: photoRes.data, ...(photoRes.expiresAt ? { expiresAt: photoRes.expiresAt } : {}) }),
        "utf-8",
      );
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, max-age=3600",
        ETag: etag,
        "Content-Length": payload.length,
      });
      res.end(payload);
      return true;
    }

    const body = method === "GET" ? {} : await readJson(req);
    const readOnly = method === "GET" || (method === "POST" && READ_ONLY_POST_PATHS.has(pathname));
    const includePhotos =
      pathname === "/api/sync/export" &&
      url.searchParams.get("includePhotos") !== "0" &&
      url.searchParams.get("includePhotos") !== "false";

    const result = await executeEngineRequest(
      { method, path: pathname + url.search, body, token },
      nodeCrypto,
      { readOnly, includePhotos },
    );
    sendJson(req, res, result.status, result.body);
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(req, res, err.status, { error: err.message });
    } else {
      console.error("[ARC-TRACK API]", err);
      sendJson(req, res, 500, { error: err instanceof Error ? err.message : "Internal server error" });
    }
  }
  return true;
}
