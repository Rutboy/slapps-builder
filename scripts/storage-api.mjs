import { randomBytes } from "node:crypto";
import { StorageFault, storageLimits } from "./storage-db.mjs";

const prefix = "/__slapps_storage/";
const lifetime = 30 * 60 * 1000;
const rateWindow = 10_000;
const maxSessions = 32;
const maxInFlight = 16;
const maxGlobalInFlight = 64;
const maxBody = storageLimits.value + 2048;
const version = 1;
const hostVersion = "0.1.0";
const id = /^[\w-]{1,128}$/;
const uuid = /^[a-f0-9-]{36}$/;
const profiles = new Set(["A", "B"]);
const operations = new Map([
  ["storage.set", ["set", 2]],
  ["storage.get", ["get", 1]],
  ["storage.remove", ["remove", 1]],
  ["storage.keys", ["keys", 0]],
]);

async function readJson(request) {
  if (Number(request.headers["content-length"]) > maxBody) {
    request.resume();
    throw new StorageFault("QUOTA_EXCEEDED");
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBody) {
      request.resume();
      throw new StorageFault("QUOTA_EXCEEDED");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    throw new StorageFault("INVALID_REQUEST");
  }
}

function fail(code) {
  throw new StorageFault(code);
}

function fields(value, names) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name))
  );
}

export function createStorageApi({
  builderOrigin,
  storage,
  canStart,
  claim,
  now = Date.now,
}) {
  const sessions = new Map();
  const byViewer = new Map();
  let globalInFlight = 0;
  let opens = 0;
  let opensSince = now();

  function revoke(session) {
    sessions.delete(session.token);
    if (byViewer.get(session.viewer) === session)
      byViewer.delete(session.viewer);
  }
  function isCurrent(session) {
    return (
      session &&
      sessions.get(session.token) === session &&
      session.expires > now() &&
      canStart(session)
    );
  }
  function prune() {
    for (const session of sessions.values()) {
      if (!isCurrent(session)) revoke(session);
    }
  }
  const timer = setInterval(prune, 30_000);
  timer.unref();

  function start(body) {
    const time = now();
    if (time - opensSince >= rateWindow) {
      opensSince = time;
      opens = 0;
    }
    if (++opens > 96) fail("RATE_LIMITED");
    if (
      !fields(body, [
        "app",
        "profile",
        "snapshot",
        "viewer",
        "generation",
        "proof",
        "version",
      ]) ||
      ![body.snapshot, body.viewer, body.generation].every(
        (value) => typeof value === "string" && uuid.test(value),
      ) ||
      typeof body.proof !== "string" ||
      !uuid.test(body.proof) ||
      typeof body.app !== "string" ||
      !id.test(body.app) ||
      !profiles.has(body.profile)
    )
      fail("INVALID_REQUEST");
    if (body.version !== version) fail("UNSUPPORTED_VERSION");
    if (!canStart(body)) fail("SESSION_EXPIRED");

    prune();
    const previous = byViewer.get(body.viewer);
    if (previous?.generation === body.generation) fail("SESSION_EXPIRED");
    if (previous) revoke(previous);
    if (sessions.size >= maxSessions) fail("RATE_LIMITED");
    if (!claim(body)) fail("SESSION_EXPIRED");
    const token = randomBytes(32).toString("base64url");
    const session = {
      token,
      viewer: body.viewer,
      snapshot: body.snapshot,
      proof: body.proof,
      version,
      generation: body.generation,
      expires: time + lifetime,
      inFlight: 0,
      window: time,
      requests: 0,
      scope: ["preview", body.app, body.profile],
    };
    sessions.set(token, session);
    byViewer.set(body.viewer, session);
    return { token, expiresIn: lifetime };
  }

  function authorize(request) {
    const match = /^Bearer ([\w-]{43})$/.exec(
      request.headers.authorization ?? "",
    );
    const session = match && sessions.get(match[1]);
    if (!isCurrent(session)) fail("SESSION_EXPIRED");
    return session;
  }

  function invoke(scope, body) {
    if (
      !fields(body, ["type", "id", "method", "args"]) ||
      body.type !== "request" ||
      !Number.isSafeInteger(body.id) ||
      body.id < 1 ||
      !Array.isArray(body.args)
    )
      fail("INVALID_REQUEST");
    const { method, args } = body;
    if (method === "runtime.getInfo") {
      if (args.length) fail("INVALID_REQUEST");
      return {
        hostVersion,
        capabilities: ["storage"],
        state: storage ? "ready" : "unavailable",
      };
    }
    const operation = operations.get(method);
    if (!operation) fail("UNKNOWN_METHOD");
    if (args.length !== operation[1]) fail("INVALID_REQUEST");
    if (!storage) fail("STORAGE_UNAVAILABLE");
    return storage[operation[0]](scope, ...args);
  }

  async function handle(request, response, action) {
    const send = (status, data) => {
      response.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      response.end(JSON.stringify(data));
    };
    if (
      request.method !== "POST" ||
      request.headers.host !== new URL(builderOrigin).host ||
      request.headers.origin !== builderOrigin ||
      request.headers["sec-fetch-site"] !== "same-origin" ||
      request.headers["sec-fetch-mode"] !== "same-origin" ||
      request.headers["x-slapps-local"] !== "1" ||
      request.headers["content-type"] !== "application/json"
    ) {
      request.resume();
      return send(403, { ok: false, error: { code: "SDK_UNAVAILABLE" } });
    }
    let session;
    let counted = false;
    try {
      if (action !== "start") session = authorize(request);
      if (action === "revoke") {
        revoke(session);
        request.resume();
        return send(200, { ok: true, result: true });
      }
      if (
        globalInFlight >= maxGlobalInFlight ||
        (session?.inFlight ?? 0) >= maxInFlight
      )
        fail("RATE_LIMITED");
      if (session) {
        if (now() - session.window >= rateWindow) {
          session.window = now();
          session.requests = 0;
        }
        if (++session.requests > 120) fail("RATE_LIMITED");
        session.inFlight++;
      }
      globalInFlight++;
      counted = true;
      const body = await readJson(request);
      if (session && !isCurrent(session)) fail("SESSION_EXPIRED");
      let result;
      if (action === "start") result = start(body);
      else if (action === "rpc") result = invoke(session.scope, body);
      else if (["usage", "export", "clear"].includes(action)) {
        if (!fields(body, [])) fail("INVALID_REQUEST");
        if (!storage) fail("STORAGE_UNAVAILABLE");
        result = storage[action](session.scope);
      } else fail("UNKNOWN_METHOD");
      if (session && !isCurrent(session)) fail("SESSION_EXPIRED");
      send(200, { ok: true, result });
    } catch (error) {
      request.resume();
      const code =
        error instanceof StorageFault
          ? error.code
          : error.errcode === 13
            ? "QUOTA_EXCEEDED"
            : error.code === "ERR_SQLITE_ERROR"
              ? "STORAGE_UNAVAILABLE"
              : "INTERNAL_ERROR";
      const status =
        code === "SESSION_EXPIRED"
          ? 401
          : code === "STORAGE_UNAVAILABLE"
            ? 503
            : code === "QUOTA_EXCEEDED"
              ? 413
              : code === "RATE_LIMITED"
                ? 429
                : 400;
      if (!response.destroyed) send(status, { ok: false, error: { code } });
    } finally {
      if (counted) {
        globalInFlight--;
        if (session) session.inFlight--;
      }
    }
  }

  return {
    middleware(request, response, next) {
      const url = request.url ?? "";
      if (!url.startsWith(prefix)) return next();
      void handle(request, response, url.slice(prefix.length));
    },
    close() {
      clearInterval(timer);
      sessions.clear();
      byViewer.clear();
    },
  };
}
