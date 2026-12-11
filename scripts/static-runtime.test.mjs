import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createStaticRuntime } from "./static-runtime.mjs";
import { libraries, libraryPath } from "../src/lib/library-registry.mjs";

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
  const policy = entry.headers.get("content-security-policy").split("; ");
  assert.ok(policy.includes("sandbox allow-scripts"));
  assert.ok(policy.includes("default-src 'none'"));
  assert.ok(policy.includes(`script-src ${base} 'unsafe-inline'`));
  assert.ok(policy.includes(`connect-src ${base}`));
  assert.deepEqual(policy.filter((directive) => directive.includes("blob:")), [
    `img-src ${base} data: blob:`,
  ]);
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

test("resolves only pinned libraries and verifies blocking errors on the exact upload", async (t) => {
  const builderOrigin = "http://localhost:53193";
  const server = createStaticRuntime(builderOrigin);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const viewer = "10000000-0000-4000-8000-000000000001";
  const publish = (files, verify = false) =>
    fetch(origin + "/snapshots", {
      method: "POST",
      headers: { Origin: builderOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ viewer, files, verify }),
    });
  const path = libraryPath(libraries[0]);
  const known = { "index.html": `<script src="./${path}"></script>` };
  const other = libraryPath(libraries[1]);
  assert.equal((await publish({ ...known, [path]: "tampered" })).status, 400);
  const badVersion = await publish(
    {
      "index.html": '<script src="./vendor/chart.js/latest/chart.js"></script>',
    },
    true,
  );
  assert.equal(badVersion.status, 422);
  assert.deepEqual((await badVersion.json()).findings, [
    "Unknown managed library reference in index.html.",
  ]);
  const badCode = await publish(
    {
      "index.html":
        '<script src="broken.js"></script><link rel="stylesheet" href="missing.css"><img src="missing.png">',
      "broken.js": "const = ;",
    },
    true,
  );
  assert.deepEqual((await badCode.json()).findings, [
    "JavaScript syntax error in the classic script broken.js.",
    "Missing link file missing.css referenced from index.html.",
    "Missing img file missing.png referenced from index.html.",
  ]);
  const checked = await publish(known, true);
  assert.equal(checked.status, 201);
  const { id, findings } = await checked.json();
  assert.deepEqual(findings, []);
  const base = origin + "/snapshots/" + id + "/";
  const asset = await fetch(base + path);
  assert.equal(asset.status, 200);
  assert.match(
    asset.headers.get("content-security-policy"),
    /default-src 'none'/,
  );
  assert.equal(
    (await asset.arrayBuffer()).byteLength,
    libraries[0].script.bytes,
  );
  assert.equal((await fetch(base + other)).status, 404);
});
