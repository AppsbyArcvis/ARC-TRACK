import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { HttpError } from "../shared/engine.ts";
import type { EngineCrypto } from "../shared/engine.ts";
import { generateBadgeSecret, generateSessionToken, hashSecret, verifySecret } from "./auth.ts";
import { generateAppIconPng } from "./icons.ts";
import { activeDbProvider, activeEngineName, activePhotoStorage, executeEngineRequest, loadAuthorizedPhoto } from "./storage.ts";

const MAX_BODY_BYTES = 20 * 1024 * 1024;

const nodeCrypto: EngineCrypto = {
  hash: async (secret) => hashSecret(secret),
  verify: async (secret, hash, salt) => verifySecret(secret, hash, salt),
  token: generateSessionToken,
  badge: generateBadgeSecret,
};

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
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
export function servePwaOrModelAsset(reqUrl: string, res: ServerResponse): boolean {
  const pathname = reqUrl.split("?")[0];
  if (pathname.endsWith("/icon-192.png") || pathname.endsWith("/icon-512.png")) {
    const png = generateAppIconPng(pathname.includes("192") ? 192 : 512);
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "public, max-age=86400" });
    res.end(png);
    return true;
  }
  if (!pathname.startsWith("/face-models/")) return false;
  const filename = path.basename(pathname);
  if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) {
    res.writeHead(400);
    res.end("Bad file name");
    return true;
  }
  const fullPath = path.join(path.resolve(process.cwd(), "node_modules/@vladmandic/face-api/model"), filename);
  if (!fs.existsSync(fullPath)) {
    res.writeHead(404);
    res.end("Model asset not found");
    return true;
  }
  res.writeHead(200, {
    "Content-Type": filename.endsWith(".json") ? "application/json" : "application/octet-stream",
    "Cache-Control": "public, max-age=86400",
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const rawUrl = req.url || "/";
  if (servePwaOrModelAsset(rawUrl, res)) return true;
  const url = new URL(rawUrl, "http://localhost");
  const pathname = url.pathname;
  if (!pathname.startsWith("/api/")) return false;
  const method = (req.method || "GET").toUpperCase();

  try {
    const engine = activeEngineName();
    if (method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        engine,
        provider: activeDbProvider(),
        photoStorage: activePhotoStorage(),
      });
      return true;
    }

    const token = bearer(req);
    const photoMatch = /^\/api\/photos\/([\w-]+)$/.exec(pathname);
    if (method === "GET" && photoMatch) {
      const photoRes = await loadAuthorizedPhoto(photoMatch[1], token);
      if (photoRes.status !== 200) {
        sendJson(res, photoRes.status, { error: photoRes.error || "Photo error" });
        return true;
      }
      sendJson(res, 200, { data: photoRes.data });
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
    sendJson(res, result.status, result.body);
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
    } else {
      console.error("[ARC-TRACK API]", err);
      sendJson(res, 500, { error: err instanceof Error ? err.message : "Internal server error" });
    }
  }
  return true;
}
