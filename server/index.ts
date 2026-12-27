import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { handleApiRequest } from "./api.ts";
import { startBackgroundScheduler } from "./jobs.ts";

const PORT = Number(process.env.PORT || 8443);
const HOST = process.env.HOST || "0.0.0.0";
const DIST_DIR = path.resolve(process.cwd(), "dist");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".bin": "application/octet-stream",
};

const COMPRESSIBLE_EXTS = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg"]);

function pickEncoding(req: http.IncomingMessage): "br" | "gzip" | null {
  const accept = String(req.headers["accept-encoding"] || "").toLowerCase();
  if (accept.includes("br")) return "br";
  if (accept.includes("gzip")) return "gzip";
  return null;
}

function serveStaticFile(req: http.IncomingMessage, res: http.ServerResponse, target: string, isImmutable: boolean) {
  const stat = fs.statSync(target);
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const cacheControl = isImmutable ? "public, max-age=31536000, immutable" : "no-cache";
  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag, "Cache-Control": cacheControl, Vary: "Accept-Encoding" });
    res.end();
    return;
  }

  const enc = COMPRESSIBLE_EXTS.has(ext) && stat.size >= 1024 ? pickEncoding(req) : null;
  const headers: http.OutgoingHttpHeaders = {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    ETag: etag,
    Vary: "Accept-Encoding",
  };

  if (req.method === "HEAD") {
    if (enc) headers["Content-Encoding"] = enc;
    else headers["Content-Length"] = stat.size;
    res.writeHead(200, headers);
    res.end();
    return;
  }

  const stream = fs.createReadStream(target);
  if (enc === "br") {
    headers["Content-Encoding"] = "br";
    res.writeHead(200, headers);
    stream.pipe(zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })).pipe(res);
    return;
  }
  if (enc === "gzip") {
    headers["Content-Encoding"] = "gzip";
    res.writeHead(200, headers);
    stream.pipe(zlib.createGzip({ level: 6 })).pipe(res);
    return;
  }

  headers["Content-Length"] = stat.size;
  res.writeHead(200, headers);
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  const handled = await handleApiRequest(req, res);
  if (handled) return;

  const urlPath = (req.url || "/").split("?")[0];
  const relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const target = path.join(DIST_DIR, safeRel);

  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    const isImmutable =
      safeRel.startsWith("assets/") ||
      safeRel.startsWith("assets\\") ||
      safeRel.startsWith("face-models/") ||
      safeRel.startsWith("face-models\\");
    serveStaticFile(req, res, target, isImmutable);
    return;
  }

  const indexHtml = path.join(DIST_DIR, "index.html");
  if (fs.existsSync(indexHtml)) {
    serveStaticFile(req, res, indexHtml, false);
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("ARC-TRACK build output not found. Run `pnpm build` first or use `pnpm dev`.");
});

server.listen(PORT, HOST, () => {
  startBackgroundScheduler();
  console.log(`ARC-TRACK production server listening on http://${HOST}:${PORT}`);
});
