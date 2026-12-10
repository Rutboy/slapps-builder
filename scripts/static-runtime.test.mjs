import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createStaticRuntime } from "./static-runtime.mjs";

test("publishes complete immutable snapshots and serves relative files with MIME types", async (t) => {
  const builderOrigin = "http://localhost:53193";
  const server = createStaticRuntime(builderOrigin);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const viewer = "10000000-0000-4000-8000-000000000001";
  const secondViewer = "10000000-0000-4000-8000-000000000002";
  const publish = (files, source = builderOrigin, owner = viewer) =>
    fetch(origin + "/snapshots", {
      method: "POST",
      headers: { Origin: source, "Content-Type": "application/json" },
      body: JSON.stringify({ files, viewer: owner }),
    });
  const files = {
    "index.html": "<!doctype html><script src='pages/main.js'></script>",
    "pages/main.js": "const value = 42;",
    "pages/help.html": "<!doctype html><h1>Help</h1>",
    "images/pixel.gif": {
      base64: "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    },
  };
  assert.equal((await publish(files, "null")).status, 403);
  for (const path of [
    "../private.js",
    "pages\\main.js",
    "/abs.js",
    "dir/%2e%2e/x.js",
  ]) {
    assert.equal((await publish({ ...files, [path]: "invalid" })).status, 400);
  }
  const first = await publish(files);
  assert.equal(first.status, 201);
  const { id } = await first.json();
  const base = origin + "/snapshots/" + id + "/";
  const entry = await fetch(base + "index.html");
  assert.match(
    entry.headers.get("content-security-policy"),
    /sandbox allow-scripts/,
  );
  assert.match(await entry.text(), /^<!doctype html><script.*pages\/main.js/);
  assert.match(
    (await fetch(base + "pages/help.html")).headers.get("content-type"),
    /^text\/html/,
  );
  assert.match(
    (await fetch(base + "images/pixel.gif")).headers.get("content-type"),
    /^image\/gif/,
  );
  assert.equal((await fetch(base + "absent.css")).status, 404);
  assert.equal((await fetch(base + "pages%2Fmain.js")).status, 400);
  assert.equal(
    (await fetch(base + "pages/main.js")).headers.get("content-type"),
    "text/javascript; charset=utf-8",
  );
  const second = await publish({
    ...files,
    "pages/main.js": "const value = 43;",
  });
  assert.notEqual((await second.json()).id, id);
  assert.equal(
    await (await fetch(base + "pages/main.js")).text(),
    "const value = 42;",
  );
  for (let change = 0; change < 10; change++) {
    assert.equal(
      (await publish(files, builderOrigin, secondViewer)).status,
      201,
    );
  }
  assert.equal(
    await (await fetch(base + "pages/main.js")).text(),
    "const value = 42;",
  );
});
