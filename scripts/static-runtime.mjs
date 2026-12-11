import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { extname } from "node:path";
import { Script } from "node:vm";
import {
  inspectProjectDependencies,
  isManagedLibraryPath,
  projectLibraryFiles,
} from "../src/lib/library-registry.mjs";
import { readRuntimeLibraryAssets } from "./runtime-library-assets.mjs";

const builder = "http://localhost:53193";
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
    isManagedLibraryPath(path) ||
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

function validateSnapshot(files, dependencies) {
  const findings = new Set(
    dependencies.invalid.map(
      (owner) => `Unknown managed library reference in ${owner}.`,
    ),
  );
  for (const { owner, path, kind, value } of dependencies.references) {
    if (findings.size >= 5) break;
    if (kind === "img" && /^data:image\//i.test(value)) continue;
    if (!path) {
      findings.add(`Non-local ${kind} reference in ${owner}.`);
      continue;
    }
    const file = files.get(path);
    if (!file) {
      findings.add(`Missing ${kind} file ${path} referenced from ${owner}.`);
    } else if (kind === "classic-script") {
      try {
        new Script(file.bytes.toString("utf8"));
      } catch {
        findings.add(`JavaScript syntax error in the classic script ${path}.`);
      }
    }
  }
  return [...findings].slice(0, 5).map((text) => text.slice(0, 240));
}

function errorBridge(builderOrigin, id, proof) {
  return `(() => {
    const target = ${JSON.stringify(builderOrigin)};
    const snapshot = ${JSON.stringify(id)};
    const proof = ${JSON.stringify(proof ?? null)};
    if (proof) {
      function connect(event) {
        const { type, generation } = event.data ?? {};
        if (!event.isTrusted || event.source !== parent || event.origin !== target ||
            type !== "static-runtime-storage-probe" || typeof generation !== "string") return;
        removeEventListener("message", connect);
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data, ports }) => {
          if (data?.type === "slapps:connect" && ports.length === 1) {
            dispatchEvent(new MessageEvent("message", { data, ports, source: parent, origin: target }));
          }
          port1.close();
        };
        addEventListener("pagehide", () => {
          port1.close();
          parent.postMessage({ type: "static-runtime-storage-hide", snapshot, proof, generation }, target);
        }, { once: true });
        parent.postMessage({ type: "static-runtime-storage-ready", snapshot, proof, generation }, target, [port2]);
      }
      addEventListener("message", connect);
    }
    let remaining = 20;
    function report(message) {
      if (remaining-- > 0) parent.postMessage({
        type: "static-runtime-error", snapshot, message: message.slice(0, 500)
      }, target);
    }
    addEventListener("error", event => {
      if (!event.isTrusted) return;
      if (event instanceof ErrorEvent) report(proof ? "JavaScript error" : event.message || "JavaScript error");
      else if (event.target instanceof HTMLScriptElement) report("Script failed to load");
      else if (event.target instanceof HTMLLinkElement) report("Stylesheet or preload failed to load");
      else if (event.target instanceof HTMLImageElement) report("Image failed to load");
    }, true);
    addEventListener("unhandledrejection", event => {
      if (!event.isTrusted) return;
      const reason = event.reason;
      report(proof ? "Unhandled promise rejection" : reason instanceof Error ? reason.message :
        typeof reason === "string" ? reason : "Unhandled promise rejection");
    });
  })();`;
}

export function createStaticRuntime(
  builderOrigin = builder,
  libraryRoot,
  localSdk,
) {
  const snapshots = new Map();
  let registryAssets;
  const server = createServer(async (req, res) => {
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
        const dependencies = inspectProjectDependencies(input.files);
        const findings =
          input.verify === true ? validateSnapshot(snapshot, dependencies) : [];
        if (dependencies.invalid.length) {
          if (input.verify === true) {
            res.setHeader("Content-Type", "application/json");
            return send(422, JSON.stringify({ findings }));
          }
          return send(400, "Unknown managed library reference");
        }
        const files = projectLibraryFiles(input.files);
        if (files.length) {
          const resources = await (registryAssets ??= readRuntimeLibraryAssets(
            libraryRoot,
          ).catch(() => undefined));
          if (!resources)
            return send(503, "Managed library integrity check failed");
          for (const { path } of files) {
            snapshot.set(path, {
              bytes:
                localSdk?.path === path ? localSdk.bytes : resources.get(path),
              mime: mimeTypes[extname(path)],
            });
          }
        }
        const id = randomUUID();
        const owned = Array.from(snapshots.keys()).filter(
          (key) => snapshots.get(key).viewer === input.viewer,
        );
        if (owned.length >= 2) snapshots.delete(owned[0]);
        const proof =
          input.verify !== true &&
          dependencies.libraries.some(({ id }) => id === "slapps-sdk")
            ? randomUUID()
            : undefined;
        snapshots.set(id, { viewer: input.viewer, files: snapshot, proof });
        if (snapshots.size > 16)
          snapshots.delete(snapshots.keys().next().value);
        res.setHeader("Content-Type", "application/json");
        return send(
          201,
          JSON.stringify(
            input.verify === true
              ? { id, findings }
              : { id, proof, localSdk: Boolean(proof && localSdk) },
          ),
        );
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
    if (path !== bridgeFile && !isManagedLibraryPath(path) && !validPath(path))
      return send(400, "Invalid path");
    const record = snapshots.get(id);
    const snapshot = record?.files;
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
        `img-src ${scope} data: blob:`,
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
      return send(200, errorBridge(builderOrigin, id, record.proof));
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
  function canStartStorage({ snapshot, viewer, proof }) {
    const record = snapshots.get(snapshot);
    if (!record?.proof || record.viewer !== viewer || record.proof !== proof)
      return false;
    return (
      [...snapshots.values()].findLast(
        (candidate) => candidate.viewer === viewer,
      ) === record
    );
  }
  return Object.assign(server, {
    canStartStorage,
    claimStorageSnapshot(context) {
      if (!canStartStorage(context)) return false;
      const record = snapshots.get(context.snapshot);
      if (record.claimed) return false;
      record.claimed = true;
      return true;
    },
  });
}
