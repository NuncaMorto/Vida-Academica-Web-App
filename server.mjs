import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createOfferingsSyncService } from "./server/ufop-offerings-fetcher.mjs";
import { createAcademicRuntime } from "./mcp/engine-loader.mjs";
import { createMcpCapabilities } from "./mcp/tools.mjs";
import { createMcpDispatcher } from "./mcp/protocol.mjs";

const gzipAsync = promisify(zlib.gzip);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

const COMPRESSIBLE_EXTS = new Set([
  ".html",
  ".css",
  ".js",
  ".mjs",
  ".json",
  ".webmanifest",
  ".svg",
  ".txt"
]);

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'"
].join("; ");

function securityHeaders() {
  return {
    "Content-Security-Policy": CSP_HEADER,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  };
}

function getCacheControl(relPosixPath) {
  if (
    relPosixPath === "index.html" ||
    relPosixPath === "sw.js" ||
    relPosixPath.startsWith("css/") ||
    relPosixPath.startsWith("js/")
  ) {
    return "no-cache";
  }
  if (relPosixPath.startsWith("assets/fonts/") || relPosixPath.startsWith("assets/icons/")) {
    return "public, max-age=31536000, immutable";
  }
  if (relPosixPath.startsWith("assets/data/")) {
    return "public, max-age=3600, stale-while-revalidate=86400";
  }
  return "public, max-age=3600";
}

function isPathInside(rootDir, candidatePath) {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedCandidate = path.resolve(candidatePath);
  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(normalizedRoot + path.sep)
  );
}

async function sendJsonResponse(req, res, statusCode, payloadObj, extraHeaders = {}) {
  const raw = Buffer.from(JSON.stringify(payloadObj), "utf8");
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  const useGzip = raw.length >= 1024 && /\bgzip\b/i.test(acceptEncoding);
  const body = useGzip ? await gzipAsync(raw) : raw;
  const headers = {
    ...securityHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding",
    ...extraHeaders,
    "Content-Length": body.length
  };
  if (useGzip) headers["Content-Encoding"] = "gzip";
  res.writeHead(statusCode, headers);
  res.end((req.method || "GET").toUpperCase() === "HEAD" ? undefined : body);
}

export function createAppServer({
  publicDir = DEFAULT_PUBLIC_DIR,
  offeringsService = null,
  publicBaseUrl = process.env.PUBLIC_BASE_URL || "https://vida-academica-ufop.cloud.run"
} = {}) {
  const resolvedPublicDir = path.resolve(publicDir);
  const resolvedOfferingsService = offeringsService || createOfferingsSyncService();
  const academicRuntime = createAcademicRuntime({
    publicDir: resolvedPublicDir,
    offeringsService: resolvedOfferingsService
  });
  const mcpCapabilities = createMcpCapabilities(academicRuntime, { publicBaseUrl });
  const mcpDispatcher = createMcpDispatcher(mcpCapabilities);

  // Bounded in-memory cache (public/ has ~28 static files) to avoid re-reading & re-gzipping 2.17MB JSON per request
  const responseCache = new Map();

  async function loadAsset(targetPath, mtimeMs, ext) {
    const cached = responseCache.get(targetPath);
    if (cached && cached.mtimeMs === mtimeMs) {
      return cached;
    }
    const raw = await fs.readFile(targetPath);
    const etag = `W/"${raw.length.toString(16)}-${crypto
      .createHash("sha1")
      .update(raw)
      .digest("hex")
      .slice(0, 12)}"`;
    const gzipped =
      COMPRESSIBLE_EXTS.has(ext) && raw.length >= 1024 ? await gzipAsync(raw) : null;
    const entry = { mtimeMs, raw, gzipped, etag };
    responseCache.set(targetPath, entry);
    return entry;
  }

  return http.createServer(async (req, res) => {
    try {
      const method = (req.method || "GET").toUpperCase();
      const rawUrl = req.url || "/";
      let parsedUrl;
      try {
        parsedUrl = new URL(rawUrl, "http://localhost");
      } catch {
        res.writeHead(400, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Bad Request");
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(parsedUrl.pathname);
      } catch {
        res.writeHead(400, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Bad Request");
        return;
      }

      // ── MCP Endpoint (Streamable HTTP: GET/POST/DELETE/OPTIONS) ───────────
      if (pathname === "/mcp" || pathname === "/mcp/") {
        await mcpDispatcher.handleHttpRequest(req, res, securityHeaders());
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, {
          ...securityHeaders(),
          Allow: "GET, HEAD",
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Method Not Allowed");
        return;
      }

      const rawPathOnly = rawUrl.split("?")[0];
      let decodedRawPath = rawPathOnly;
      try {
        decodedRawPath = decodeURIComponent(rawPathOnly);
      } catch {
        res.writeHead(400, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Bad Request");
        return;
      }
      const segments = pathname.split("/");
      const rawSegments = decodedRawPath.split("/");
      if (
        pathname.includes("\0") ||
        decodedRawPath.includes("\0") ||
        segments.includes("..") ||
        rawSegments.includes("..") ||
        rawPathOnly.includes("..") ||
        pathname.includes("\\") ||
        decodedRawPath.includes("\\")
      ) {
        res.writeHead(403, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Forbidden");
        return;
      }

      if (pathname === "/healthz") {
        await sendJsonResponse(req, res, 200, { status: "ok" });
        return;
      }

      // ── Live UFOP Offerings API ───────────────────────────────────────────
      if (pathname === "/api/offerings/semesters") {
        try {
          const force = parsedUrl.searchParams.get("force") === "1";
          const semInfo = await resolvedOfferingsService.listSemesters({ force });
          await sendJsonResponse(req, res, 200, {
            ...semInfo,
            cache: resolvedOfferingsService.getCacheSummary()
          });
        } catch (err) {
          await sendJsonResponse(req, res, 502, {
            error: "UFOP_UNREACHABLE",
            message: err instanceof Error ? err.message : "Não foi possível consultar o Zeppelin10 da UFOP.",
            cache: resolvedOfferingsService.getCacheSummary()
          });
        }
        return;
      }

      if (pathname === "/api/offerings/live") {
        try {
          const semester = (parsedUrl.searchParams.get("semester") || "").trim();
          const force = parsedUrl.searchParams.get("force") === "1";
          const result = await resolvedOfferingsService.syncOfferings({ semester, force });
          await sendJsonResponse(req, res, 200, {
            fromCache: result.fromCache,
            fetchedAt: result.fetchedAt,
            catalog: result.catalog
          });
        } catch (err) {
          await sendJsonResponse(req, res, 502, {
            error: "UFOP_SYNC_FAILED",
            message: err instanceof Error ? err.message : "Falha ao puxar ofertas do site da UFOP."
          });
        }
        return;
      }

      if (pathname === "/api/offerings/sync") {
        const semester = (parsedUrl.searchParams.get("semester") || "").trim();
        const force = parsedUrl.searchParams.get("force") === "1";

        res.writeHead(200, {
          ...securityHeaders(),
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no"
        });

        let closed = false;
        req.on("close", () => {
          closed = true;
        });

        const sendEvent = (eventName, dataObj) => {
          if (closed || res.writableEnded) return;
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(dataObj)}\n\n`);
        };

        try {
          const result = await resolvedOfferingsService.syncOfferings({
            semester,
            force,
            onProgress: (evt) => sendEvent("progress", evt)
          });
          sendEvent("complete", {
            fromCache: result.fromCache,
            fetchedAt: result.fetchedAt,
            catalog: result.catalog
          });
        } catch (err) {
          sendEvent("sync_error", {
            message: err instanceof Error ? err.message : "Falha ao sincronizar ofertas com o Zeppelin10 UFOP."
          });
        } finally {
          if (!res.writableEnded) res.end();
        }
        return;
      }

      // ── Static Assets & PWA Shell ─────────────────────────────────────────
      let relPath = pathname.replace(/^\/+/, "");
      if (!relPath) {
        relPath = "index.html";
      }

      let targetPath = path.resolve(resolvedPublicDir, relPath);
      if (!isPathInside(resolvedPublicDir, targetPath)) {
        res.writeHead(403, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Forbidden");
        return;
      }

      let stat = null;
      let isDirWithoutIndex = false;
      try {
        stat = await fs.stat(targetPath);
        if (stat.isDirectory()) {
          const dirIndex = path.join(targetPath, "index.html");
          try {
            const idxStat = await fs.stat(dirIndex);
            if (idxStat.isFile()) {
              targetPath = dirIndex;
              stat = idxStat;
            } else {
              stat = null;
              isDirWithoutIndex = true;
            }
          } catch {
            stat = null;
            isDirWithoutIndex = true;
          }
        }
      } catch {
        stat = null;
      }

      // Redirect unknown extensionless paths to "/" so relative "./" assets never 404
      if (!stat && !isDirWithoutIndex && !path.extname(relPath)) {
        res.writeHead(302, {
          ...securityHeaders(),
          Location: "/",
          "Cache-Control": "no-store"
        });
        res.end();
        return;
      }

      if (!stat || !stat.isFile()) {
        res.writeHead(404, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(method === "HEAD" ? undefined : "Not Found");
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const relPosix = path.relative(resolvedPublicDir, targetPath).replace(/\\/g, "/");
      const asset = await loadAsset(targetPath, stat.mtimeMs, ext);

      const acceptEncoding = String(req.headers["accept-encoding"] || "");
      const useGzip = Boolean(asset.gzipped && /\bgzip\b/i.test(acceptEncoding));
      const body = useGzip ? asset.gzipped : asset.raw;

      const headers = {
        ...securityHeaders(),
        "Content-Type": contentType,
        "Cache-Control": getCacheControl(relPosix),
        ETag: asset.etag
      };
      if (COMPRESSIBLE_EXTS.has(ext)) {
        headers["Vary"] = "Accept-Encoding";
      }
      if (useGzip) {
        headers["Content-Encoding"] = "gzip";
      }

      if (req.headers["if-none-match"] === asset.etag) {
        res.writeHead(304, headers);
        res.end();
        return;
      }

      headers["Content-Length"] = body.length;
      res.writeHead(200, headers);
      res.end(method === "HEAD" ? undefined : body);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Internal Server Error");
      } else {
        res.destroy();
      }
    }
  });
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const parsedPort = Number.parseInt(process.env.PORT || "8080", 10);
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 8080;
  const host = process.env.HOST || "0.0.0.0";
  const server = createAppServer();

  server.listen(port, host, () => {
    console.log(`Vida Academica UFOP Web App + MCP listening on http://${host}:${port}`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
