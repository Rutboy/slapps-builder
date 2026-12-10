import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const builder = "http://localhost:53193";
const port = 53194;
const maxSnapshotBytes = 12 * 1024 * 1024;
const maxRequestBytes = 32 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const bridgeFile = "__static_preview_errors__.js";
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

function validPath(path) {
  if (
    !path ||
    path.length > 240 ||
    /[\\%:?#\p{Cc}]/u.test(path) ||
    path === bridgeFile
  )
    return false;
  const parts = path.split("/");
  return (
    parts.length <= 24 && parts.every((part) => part && !part.startsWith("."))
  );
}

function parseSnapshot(input) {
  if (
    !input?.files ||
    typeof input.files !== "object" ||
    Array.isArray(input.files)
  )
    return;
  const entries = Object.entries(input.files);
  if (entries.length > 1_000 || typeof input.files["index.html"] !== "string")
    return;
  const snapshot = new Map();
  let total = 0;
  for (const [path, content] of entries) {
    if (!validPath(path) || /(?:^|\/)package\.json$/i.test(path)) return;
    const mime = mimeTypes[extname(path).toLowerCase()];
    if (!mime) return;
    let bytes;
    if (
      typeof content === "string" &&
      !mime.startsWith("font/") &&
      (!mime.startsWith("image/") || mime === mimeTypes[".svg"])
    ) {
      bytes = Buffer.from(content);
    } else if (
      typeof content?.base64 === "string" &&
      /^(?:image|font)\//.test(mime)
    ) {
      bytes = Buffer.from(content.base64, "base64");
      if (bytes.toString("base64") !== content.base64) return;
    } else {
      return;
    }
    total += bytes.length;
    if (total > maxSnapshotBytes) return;
    snapshot.set(path, { bytes, mime });
  }
  return snapshot;
}

function errorBridge(builderOrigin, id) {
  return `(() => {
    const target = ${JSON.stringify(builderOrigin)};
    const snapshot = ${JSON.stringify(id)};
    let remaining = 20;
    function report(message) {
      if (remaining-- > 0) parent.postMessage({
        type: "static-runtime-error", snapshot, message: message.slice(0, 500)
      }, target);
    }
    addEventListener("error", event => {
      if (event instanceof ErrorEvent) report(event.message || "JavaScript error");
      else if (event.target instanceof HTMLScriptElement) report("Script failed to load");
    }, true);
    addEventListener("unhandledrejection", event => {
      const reason = event.reason;
      report(reason instanceof Error ? reason.message :
        typeof reason === "string" ? reason : "Unhandled promise rejection");
    });
  })();`;
}

export function createStaticRuntime(builderOrigin = builder) {
  const snapshots = new Map();
  return createServer(async (req, res) => {
    const send = (status, body = "") => {
      res.statusCode = status;
      res.end(req.method === "HEAD" ? undefined : body);
    };
    const origin = "http://127.0.0.1:" + req.socket.localPort;
    if (req.headers.host !== new URL(origin).host) return send(403);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), display-capture=(), payment=(), usb=(), fullscreen=(), clipboard-read=(), clipboard-write=()",
    );

    if (
      req.url === "/snapshots" &&
      (req.method === "POST" || req.method === "OPTIONS")
    ) {
      if (req.headers.origin !== builderOrigin) return send(403);
      res.setHeader("Access-Control-Allow-Origin", builderOrigin);
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        return send(204);
      }
      if (req.headers["content-type"] !== "application/json") return send(415);
      if (Number(req.headers["content-length"]) > maxRequestBytes)
        return send(413);
      const chunks = [];
      let size = 0;
      try {
        // Leave the socket open long enough to return 413 for a chunked body.
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > maxRequestBytes) {
            req.resume();
            return send(413);
          }
          chunks.push(chunk);
        }
        const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (typeof input?.viewer !== "string" || !uuid.test(input.viewer))
          return send(400, "Invalid viewer");
        const snapshot = parseSnapshot(input);
        if (!snapshot) return send(400, "Invalid static snapshot");
        const id = randomUUID();
        const owned = Array.from(snapshots.keys()).filter(
          (key) => snapshots.get(key).viewer === input.viewer,
        );
        if (owned.length >= 2) snapshots.delete(owned[0]);
        snapshots.set(id, { viewer: input.viewer, files: snapshot });
        if (snapshots.size > 16)
          snapshots.delete(snapshots.keys().next().value);
        res.setHeader("Content-Type", "application/json");
        return send(201, JSON.stringify({ id }));
      } catch {
        return send(400, "Invalid static snapshot");
      }
    }

    if (req.method !== "GET" && req.method !== "HEAD") return send(405);
    const match = /^\/snapshots\/([a-f0-9-]{36})\/([^?]*)/.exec(req.url ?? "");
    if (!match) return send(404, "File not found");
    const [, id, encoded] = match;
    let path;
    try {
      const parts = (encoded || "index.html")
        .split("/")
        .map(decodeURIComponent);
      if (parts.some((part) => part.includes("/")))
        return send(400, "Invalid path");
      path = parts.join("/");
    } catch {
      return send(400, "Invalid path");
    }
    if (path !== bridgeFile && !validPath(path))
      return send(400, "Invalid path");
    const snapshot = snapshots.get(id)?.files;
    if (!snapshot) return send(404, "Snapshot not found");
    const scope = `${origin}/snapshots/${id}/`;
    res.setHeader(
      "Content-Security-Policy",
      [
        "sandbox allow-scripts",
        "default-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        `frame-ancestors ${builderOrigin}`,
        `script-src ${scope} 'unsafe-inline'`,
        `style-src ${scope} 'unsafe-inline'`,
        `img-src ${scope} data:`,
        `font-src ${scope}`,
        `connect-src ${scope}`,
      ].join("; "),
    );
    if (req.headers.origin === "null") {
      res.setHeader("Access-Control-Allow-Origin", "null");
      res.setHeader("Vary", "Origin");
    }
    if (path === bridgeFile) {
      res.setHeader("Content-Type", mimeTypes[".js"]);
      return send(200, errorBridge(builderOrigin, id));
    }
    const file = snapshot.get(path);
    if (!file) return send(404, "File not found");
    res.setHeader("Content-Type", file.mime);
    if (file.mime !== mimeTypes[".html"]) return send(200, file.bytes);
    const html = file.bytes.toString("utf8").replace(/^\uFEFF/, "");
    const prefix =
      /^(?:\s|<!--[\s\S]*?-->)*<!doctype\s+html[^>]*>/i.exec(html)?.[0] ?? "";
    return send(
      200,
      prefix +
        `<script src="${scope}${bridgeFile}" crossorigin="anonymous"></script>` +
        html.slice(prefix.length),
    );
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  createStaticRuntime().listen(port, "127.0.0.1", () => {
    console.log(`Static runtime on http://127.0.0.1:${port}`);
  });
}
