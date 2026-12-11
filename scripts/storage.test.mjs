import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openStorage, storageLimits } from "./storage-db.mjs";
import { createStorageApi } from "./storage-api.mjs";

const appA = ["preview", "app-1", "A"];
const otherScopes = [
  ["preview", "app-1", "B"],
  ["preview", "app-2", "A"],
  ["published", "app-1", "A"],
];

function tempDatabase(t) {
  const directory = mkdtempSync(join(tmpdir(), "slapps-storage-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, "data.sqlite");
}

test("migrates once, retains data across reopen, and isolates app, profile and environment", (t) => {
  const path = tempDatabase(t);
  let storage = openStorage(path);
  try {
    assert.equal(
      storage.set(appA, "habit", { title: "Read", checked: true }),
      true,
    );
    storage.set(appA, "nullable", null);
    for (const scope of otherScopes) {
      assert.deepEqual(storage.get(scope, "habit"), { found: false });
      assert.deepEqual(storage.keys(scope), []);
    }
  } finally {
    storage.close();
  }
  storage = openStorage(path);
  try {
    assert.deepEqual(storage.get(appA, "habit"), {
      found: true,
      value: { title: "Read", checked: true },
    });
    assert.deepEqual(storage.get(appA, "nullable"), {
      found: true,
      value: null,
    });
    assert.deepEqual(storage.keys(appA), ["habit", "nullable"]);
    assert.equal(storage.remove(appA, "missing"), true);
    assert.deepEqual(storage.export(appA), [
      { key: "habit", value: { title: "Read", checked: true } },
      { key: "nullable", value: null },
    ]);
  } finally {
    storage.close();
  }
  const database = new DatabaseSync(path);
  try {
    assert.equal(database.prepare("PRAGMA user_version").get().user_version, 1);
  } finally {
    database.close();
  }
});

test("unknown migration leaves the database and existing records intact", (t) => {
  const path = tempDatabase(t);
  const initial = new DatabaseSync(path);
  initial.exec(
    "CREATE TABLE existing (value INTEGER); INSERT INTO existing VALUES (42); PRAGMA user_version=9;",
  );
  initial.close();
  assert.throws(() => openStorage(path), /Unsupported storage schema/);
  const database = new DatabaseSync(path);
  try {
    assert.equal(
      database.prepare("SELECT value FROM existing").get().value,
      42,
    );
    assert.equal(database.prepare("PRAGMA user_version").get().user_version, 9);
  } finally {
    database.close();
  }
});

test("quota checks UTF-8 bytes, replacements and total footprint atomically on two connections", (t) => {
  const path = tempDatabase(t);
  const limits = {
    ...storageLimits,
    value: 12,
    space: 14,
    keys: 2,
    total: 115,
  };
  const first = openStorage(path, limits);
  const second = openStorage(path, limits);
  try {
    assert.throws(() => first.set(appA, "size", "é".repeat(6)), {
      code: "QUOTA_EXCEEDED",
    });
    first.set(appA, "count", "é".repeat(3));
    assert.deepEqual(first.usage(appA), { keys: 1, bytes: 8, limit: 14 });
    assert.throws(() => second.set(appA, "other", "x".repeat(6)), {
      code: "QUOTA_EXCEEDED",
    });
    assert.throws(() => second.set(otherScopes[0], "other", null), {
      code: "QUOTA_EXCEEDED",
    });
    second.set(appA, "count", 1);
    assert.deepEqual(first.get(appA, "count"), { found: true, value: 1 });
    assert.throws(() => first.set(appA, "bad", Infinity), {
      code: "INVALID_VALUE",
    });
    assert.throws(() => first.set(appA, "", 1), { code: "INVALID_KEY" });
    first.clear(appA);
    second.set(otherScopes[0], "other", true);
    assert.deepEqual(first.keys(appA), []);
  } finally {
    first.close();
    second.close();
  }
});

test("key and namespace quotas preserve prior values after rejected writes", () => {
  const storage = openStorage(":memory:", {
    ...storageLimits,
    keys: 2,
    space: 6,
  });
  try {
    storage.set(appA, "a", 1);
    storage.set(appA, "b", true);
    assert.throws(() => storage.set(appA, "c", 2), { code: "QUOTA_EXCEEDED" });
    assert.throws(() => storage.set(appA, "a", "🌿"), {
      code: "QUOTA_EXCEEDED",
    });
    assert.deepEqual(storage.get(appA, "a"), { found: true, value: 1 });
  } finally {
    storage.close();
  }
});

test("HTTP privacy, capability authentication, strict request handling and session lifecycle", async (t) => {
  let time = 0;
  let current = true;
  const claimed = new Set();
  const storage = openStorage(":memory:", { ...storageLimits, keys: 1 });
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  const api = createStorageApi({
    builderOrigin: url,
    storage,
    canStart: () => current,
    claim: ({ snapshot }) => {
      if (claimed.has(snapshot)) return false;
      claimed.add(snapshot);
      return true;
    },
    now: () => time,
  });
  server.on("request", (req, res) =>
    api.middleware(req, res, () => res.writeHead(404).end()),
  );
  t.after(() => {
    api.close();
    storage.close();
    server.closeAllConnections();
    server.close();
  });
  const start = {
    app: "fixture",
    profile: "A",
    version: 1,
    viewer: crypto.randomUUID(),
    snapshot: crypto.randomUUID(),
    proof: crypto.randomUUID(),
    generation: crypto.randomUUID(),
  };
  async function send(action, input, token, extra = {}) {
    const response = await fetch(url + "/__slapps_storage/" + action, {
      method: "POST",
      mode: "same-origin",
      headers: {
        Origin: url,
        "Sec-Fetch-Site": "same-origin",
        "Content-Type": "application/json",
        "X-Slapps-Local": "1",
        ...(token && { Authorization: "Bearer " + token }),
        ...extra,
      },
      body: typeof input === "string" ? input : JSON.stringify(input),
    });
    return { status: response.status, ...(await response.json()) };
  }
  const request = (method, ...args) => ({
    type: "request",
    id: 1,
    method,
    args,
  });
  assert.equal(
    (await send("start", start, undefined, { Origin: "null" })).status,
    403,
  );
  assert.equal(
    (await send("start", start, undefined, { "Sec-Fetch-Site": "cross-site" }))
      .status,
    403,
  );
  assert.equal(
    (await send("start", { ...start, version: 2 })).error.code,
    "UNSUPPORTED_VERSION",
  );
  const {
    result: { token },
  } = await send("start", start);
  assert.equal((await send("start", start)).error.code, "SESSION_EXPIRED");
  assert.equal((await send("rpc", request("storage.keys"))).status, 401);
  assert.equal(
    (await send("rpc", request("storage.set", "a", null), token)).ok,
    true,
  );
  assert.equal(
    (await send("rpc", "{bad", token)).error.code,
    "INVALID_REQUEST",
  );
  assert.equal(
    (await send("rpc", request("storage.set", "a", "x".repeat(270_000)), token))
      .status,
    413,
  );
  assert.equal(
    (await send("rpc", request("unlisted"), token)).error.code,
    "UNKNOWN_METHOD",
  );
  assert.equal(
    (await send("rpc", { ...request("storage.get", "a"), app: "other" }, token))
      .error.code,
    "INVALID_REQUEST",
  );
  assert.equal(
    (await send("rpc", { ...request("storage.get", "a"), user_id: "B" }, token))
      .error.code,
    "INVALID_REQUEST",
  );
  assert.deepEqual(
    (await send("rpc", request("storage.get", "a"), token)).result,
    { found: true, value: null },
  );
  assert.deepEqual((await send("export", {}, token)).result, [
    { key: "a", value: null },
  ]);
  assert.equal((await send("clear", {}, token)).result, true);
  assert.equal((await send("usage", {}, token)).result.keys, 0);
  const writes = await Promise.all([
    send("rpc", request("storage.set", "first", 1), token),
    send("rpc", request("storage.set", "second", 2), token),
  ]);
  assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 413]);
  assert.equal((await send("usage", {}, token)).result.keys, 1);
  assert.equal((await send("revoke", {}, token)).result, true);
  assert.equal((await send("rpc", request("storage.keys"), token)).status, 401);
  assert.equal((await send("start", start)).status, 401);
  const next = await send("start", {
    ...start,
    snapshot: crypto.randomUUID(),
    generation: crypto.randomUUID(),
  });
  current = false;
  assert.equal(
    (await send("rpc", request("storage.keys"), next.result.token)).status,
    401,
  );
  current = true;
  const last = await send("start", {
    ...start,
    snapshot: crypto.randomUUID(),
    generation: crypto.randomUUID(),
  });
  time += last.result.expiresIn;
  assert.equal(
    (await send("rpc", request("storage.keys"), last.result.token)).status,
    401,
  );
  const openAnother = () =>
    send("start", {
      ...start,
      viewer: crypto.randomUUID(),
      snapshot: crypto.randomUUID(),
      generation: crypto.randomUUID(),
    });
  const active = [];
  for (let count = 0; count < 32; count++) {
    const response = await openAnother();
    assert.equal(response.status, 200);
    active.push(response.result.token);
  }
  assert.equal((await openAnother()).error.code, "RATE_LIMITED");
  assert.equal((await send("revoke", {}, active[0])).status, 200);
  assert.equal((await openAnother()).status, 200);
});
