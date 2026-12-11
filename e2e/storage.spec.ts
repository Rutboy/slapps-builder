import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import JSZip from "jszip";
import { openActiveProject, waitForAppReady } from "./helpers/app-ready";
import { localPorts } from "../scripts/local-ports.mjs";
import type { useConversationStore } from "../src/store/conversation";
type Sdk = {
  runtime: { getInfo(): Promise<unknown> };
  storage: {
    keys(): Promise<string[]>;
    set(key: string, value: string): Promise<void>;
  };
};
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Static preview"]');
async function selectProfile(page: Page, value: "A" | "B") {
  const profile = page.getByLabel("Storage profile");
  const data = page.getByText("App data", { exact: true });
  if (
    !(await page
      .getByText("Diagnostics · experimental", { exact: true })
      .isVisible())
  )
    await data.click();
  if (!(await profile.isVisible()))
    await page.getByText("Diagnostics · experimental", { exact: true }).click();
  await profile.selectOption(value);
}
const { builderPort, runtimePort } = localPorts();
const origin = "http://localhost:" + builderPort;
const localOrigins = [origin, "http://127.0.0.1:" + runtimePort];

test.beforeEach(async ({ context }) => {
  await context.route("**/*", (route) =>
    localOrigins.includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort("blockedbyclient"),
  );
});

async function loadFixture(name: string) {
  return readFile(
    new URL(`./fixtures/storage/${name}/index.html`, import.meta.url),
    "utf8",
  );
}

async function newProject(page: Page, html: string, title: string) {
  const id = await page.evaluate(
    async ({ html, title }) => {
      const module = "/src/store/conversation.ts";
      const store: typeof useConversationStore = (await import(module))
        .useConversationStore;
      const state = store.getState();
      const id = state.createConversation();
      state.renameConversation(id, title);
      store.getState().replaceProject({ files: { "index.html": html } });
      return id;
    },
    { html, title },
  );
  if (await page.getByRole("heading", { name: "My apps" }).isVisible()) {
    await openActiveProject(page);
  }
  return id;
}

async function revise(page: Page, html: string) {
  await page.evaluate(async (source) => {
    const module = "/src/store/conversation.ts";
    const { useConversationStore } = await import(module);
    useConversationStore.getState().setFiles(() => ({ "index.html": source }));
  }, html);
}

async function recordRevision(page: Page, label: string) {
  return page.evaluate(async (label) => {
    const conversation = "/src/store/conversation.ts";
    const snapshot = "/src/store/snapshot.ts";
    const { useConversationStore } = await import(conversation);
    const { useSnapshotStore } = await import(snapshot);
    const state = useConversationStore.getState();
    const project = state.conversations[state.activeId];
    return useSnapshotStore
      .getState()
      .createSnapshot(project.id, label, project.files, project.assets)
      .id as string;
  }, label);
}

async function playRound(frame: FrameLocator, points: number) {
  await frame.getByRole("button", { name: "Start round" }).click();
  for (let point = 0; point < points; point++) {
    await frame.getByRole("button", { name: "Hit target" }).click();
  }
  await frame.getByRole("button", { name: "Finish round" }).click();
}

async function ready(page: Page) {
  await expect(preview(page).locator("p[role=status]")).toHaveText("Ready");
}

async function inspectStorage(frame: FrameLocator) {
  return frame.locator("body").evaluate(async () => {
    const { slapps } = globalThis as typeof globalThis & { slapps: Sdk };
    const info = await slapps.runtime.getInfo();
    const error = await slapps.storage.set("large", "é".repeat(150_000)).then(
      () => "unexpected approval",
      (reason) => reason.code,
    );
    return { info, error, keys: await slapps.storage.keys() };
  });
}

const fixtures = [
  {
    name: "habits",
    key: "habits",
    async write(frame: FrameLocator) {
      await frame.getByLabel("Habit name").fill("Read 10 pages");
      await frame.getByRole("button", { name: "Add habit" }).click();
      await frame.getByRole("button", { name: "Mark complete" }).click();
    },
    async verify(frame: FrameLocator, saved: boolean) {
      await expect(frame.getByText("Read 10 pages (complete)")).toHaveCount(
        saved ? 1 : 0,
      );
    },
  },
  {
    name: "subscriptions",
    key: "subscriptions",
    async write(frame: FrameLocator) {
      await frame.getByLabel("Subscription name").fill("Cloud notes");
      await frame.getByLabel("Monthly cost").fill("12.50");
      await frame.getByRole("button", { name: "Add subscription" }).click();
      await frame.getByRole("button", { name: "Edit subscription" }).click();
      await frame.getByLabel("Monthly cost").fill("15");
      await frame.getByRole("button", { name: "Save subscription" }).click();
    },
    async verify(frame: FrameLocator, saved: boolean) {
      await expect(frame.getByTestId("monthly-total")).toHaveText(
        saved ? "15.00" : "0.00",
      );
    },
  },
  {
    name: "game",
    key: "best",
    write: (frame: FrameLocator) => playRound(frame, 2),
    async verify(frame: FrameLocator, saved: boolean) {
      await expect(frame.getByTestId("best")).toHaveText(saved ? "2" : "0");
    },
  },
];

for (const fixture of fixtures) {
  test(`${fixture.name} persists across edits and reloads with isolated test profiles`, async ({
    page,
  }) => {
    await page.goto("/");
    await waitForAppReady(page);
    const html = await loadFixture(fixture.name);
    const app = await newProject(page, html, "Storage " + fixture.name);
    await ready(page);
    await fixture.write(preview(page));
    await fixture.verify(preview(page), true);
    expect(await inspectStorage(preview(page))).toEqual({
      error: "QUOTA_EXCEEDED",
      info: {
        capabilities: ["storage"],
        state: "ready",
        sdkVersion: "0.1.0",
        protocolVersion: 1,
        hostVersion: "0.1.0",
      },
      keys: [fixture.key],
    });
    await page.reload();
    await waitForAppReady(page);
    await openActiveProject(page);
    await ready(page);
    await fixture.verify(preview(page), true);
    const before = await recordRevision(page, "storage-before-edit");
    await revise(
      page,
      html.replace("</html>", "<footer>Updated app source</footer></html>"),
    );
    await expect(preview(page).getByText("Updated app source")).toBeVisible();
    await fixture.verify(preview(page), true);
    await recordRevision(page, "storage-after-edit");
    await page.evaluate(
      async ({ app, before }) => {
        const path = "/src/store/conversation.ts";
        const { useConversationStore } = await import(path);
        useConversationStore.getState().checkoutSnapshot(app, before);
      },
      { app, before },
    );
    await expect(preview(page).getByText("Updated app source")).toHaveCount(0);
    await ready(page);
    await fixture.verify(preview(page), true);
    if (fixture.name === "habits") {
      await page.evaluate(async () => {
        const path = "/src/store/conversation.ts";
        const { useConversationStore } = await import(path);
        useConversationStore.getState().ensureWritableBranch();
      });
      await revise(
        page,
        html.replace("</html>", "<footer>Branched app source</footer></html>"),
      );
      await expect(
        preview(page).getByText("Branched app source"),
      ).toBeVisible();
      await ready(page);
      await fixture.verify(preview(page), true);
    }
    await selectProfile(page, "B");
    await ready(page);
    await fixture.verify(preview(page), false);
    if (fixture.name === "game") {
      await playRound(preview(page), 1);
      await expect(preview(page).getByTestId("best")).toHaveText("1");
    }
    await selectProfile(page, "A");
    await ready(page);
    await fixture.verify(preview(page), true);
    if (fixture.name === "game") {
      await selectProfile(page, "B");
      await ready(page);
      await expect(preview(page).getByTestId("best")).toHaveText("1");
    } else {
      const deleteLabel =
        fixture.name === "habits" ? "Delete habit" : "Delete subscription";
      await preview(page).getByRole("button", { name: deleteLabel }).click();
      await fixture.verify(preview(page), false);
      await page.reload();
      await waitForAppReady(page);
      await openActiveProject(page);
      await ready(page);
      await fixture.verify(preview(page), false);
    }
  });
}

test("isolates separate projects, rejects direct iframe storage and manages only active profile data", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await waitForAppReady(page);
  const html = await loadFixture("habits");
  const firstSession = page.waitForResponse(
    (response) =>
      response.url().endsWith("/__slapps_storage/start") && response.ok(),
  );
  const original = await newProject(page, html, "Original habits");
  await ready(page);
  const {
    result: { token: retired },
  } = await (await firstSession).json();
  await fixtures[0].write(preview(page));
  await fixtures[0].verify(preview(page), true);
  const unsafe = await preview(page)
    .locator("body")
    .evaluate(async (_element, url) => {
      const facts = { parent: false, settings: false, direct: false };
      try {
        facts.parent = Boolean(parent.document.body);
      } catch {
        /* opaque */
      }
      try {
        facts.settings = Boolean(
          parent.localStorage.getItem("open-builder-settings"),
        );
      } catch {
        /* opaque */
      }
      try {
        facts.direct = (
          await fetch(url + "/__slapps_storage/start", {
            method: "POST",
            body: "{}",
          })
        ).ok;
      } catch {
        /* CSP blocks the request */
      }
      return facts;
    }, origin);
  expect(unsafe).toEqual({ parent: false, settings: false, direct: false });
  for (const url of [
    "/.slapps-data/storage.sqlite",
    "http://127.0.0.1:" + runtimePort + "/storage.sqlite",
  ]) {
    const response = await request.get(url);
    expect((await response.body()).subarray(0, 15).toString()).not.toBe(
      "SQLite format 3",
    );
  }
  const fork = await page.evaluate(async () => {
    const path = "/src/store/conversation.ts";
    const { useConversationStore } = await import(path);
    const state = useConversationStore.getState();
    const id = state.forkConversation();
    state.renameConversation(id, "Copied sources");
    return id;
  });
  expect(fork).not.toBe(original);
  await ready(page);
  await fixtures[0].verify(preview(page), false);
  const oldStatus = await page.evaluate(async (token) => {
    const response = await fetch("/__slapps_storage/rpc", {
      method: "POST",
      mode: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Slapps-Local": "1",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({
        type: "request",
        id: 1,
        method: "storage.keys",
        args: [],
      }),
    });
    return response.status;
  }, retired);
  expect(oldStatus).toBe(401);
  await page.evaluate(async (id) => {
    const module = "/src/store/conversation.ts";
    const { useConversationStore } = await import(module);
    const state = useConversationStore.getState();
    state.renameConversation(id, "Renamed habits");
    state.switchConversation(id);
  }, original);
  await ready(page);
  await fixtures[0].verify(preview(page), true);
  await page.getByText("App data", { exact: true }).click();
  await page.getByRole("button", { name: "Show usage" }).click();
  await expect(page.getByText(/1 keys .* bytes/)).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export data" }).click();
  const downloaded = await downloadPromise;
  const file = await downloaded.path();
  expect(await readFile(file!, "utf8")).toContain("Read 10 pages");

  const zipData = await page.evaluate(async (source) => {
    const path = "/src/lib/project-assets/archive.ts";
    const { buildProjectZip } = await import(path);
    const blob = await buildProjectZip({ "index.html": source });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, html);
  const zip = await JSZip.loadAsync(Uint8Array.from(zipData));
  expect(zip.file("vendor/slapps-sdk/0.1.0/slapps.js")).toBeTruthy();
  expect(zip.file("vendor/slapps-sdk/0.1.0/LICENSE.txt")).toBeTruthy();
  expect(await zip.file("index.html")!.async("string")).not.toContain(
    "Read 10 pages",
  );
  const archive = await page.evaluate(async (bytes) => {
    const path = "/src/lib/utils/project-import.ts";
    const { stageProjectFromZip } = await import(path);
    const zip = new File([Uint8Array.from(bytes)], "copy.zip", {
      type: "application/zip",
    });
    const result = await stageProjectFromZip(zip);
    return result.files;
  }, zipData);
  expect(archive["index.html"]).toBe(html);
  const asset = zip.file("vendor/slapps-sdk/0.1.0/slapps.js")!;
  const pinned = await asset.async("uint8array");
  pinned[0] ^= 1;
  zip.file("vendor/slapps-sdk/0.1.0/slapps.js", pinned);
  const altered = await zip.generateAsync({ type: "uint8array" });
  const importError = await page.evaluate(async (bytes) => {
    const path = "/src/lib/utils/project-import.ts";
    const { stageProjectFromZip } = await import(path);
    return stageProjectFromZip(
      new File([Uint8Array.from(bytes)], "bad.zip"),
    ).then(
      () => "",
      (error: Error) => error.message,
    );
  }, Array.from(altered));
  expect(importError).toContain("checksum mismatch");

  await page
    .getByRole("button", { name: "Add attachment", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Upload project", exact: true })
    .click();
  await page.locator('input[accept*="application/zip"]').setInputFiles({
    name: "habits-copy.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zipData),
  });
  await page
    .getByRole("button", { name: "Import project", exact: true })
    .click();
  await ready(page);
  await fixtures[0].verify(preview(page), false);
  await page.evaluate(async (id) => {
    const module = "/src/store/conversation.ts";
    const { useConversationStore } = await import(module);
    useConversationStore.getState().switchConversation(id);
  }, original);
  await ready(page);
  await fixtures[0].verify(preview(page), true);

  await selectProfile(page, "B");
  await ready(page);
  await expect(page.getByText("App data", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show usage" }).click();
  await expect(page.getByText(/0 keys .* bytes/)).toBeVisible();
  await selectProfile(page, "A");
  await ready(page);
  await page.getByRole("button", { name: "Delete data", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm deletion", exact: true })
    .click();
  await ready(page);
  await page.getByRole("button", { name: "Show usage" }).click();
  await expect(page.getByText(/0 keys .* bytes/)).toBeVisible();
  await page.reload();
  await waitForAppReady(page);
  await openActiveProject(page);
  await ready(page);
  await fixtures[0].verify(preview(page), false);
});

test("the exported app reports missing host and runs with a protocol-compatible mock", async ({
  page,
}) => {
  await page.goto("/");
  await waitForAppReady(page);
  const html = await loadFixture("habits");
  const zipData = await page.evaluate(async (source) => {
    const path = "/src/lib/project-assets/archive.ts";
    const { buildProjectZip } = await import(path);
    return Array.from(
      new Uint8Array(
        await (await buildProjectZip({ "index.html": source })).arrayBuffer(),
      ),
    );
  }, html);
  const zip = await JSZip.loadAsync(Uint8Array.from(zipData));
  const target = "http://127.0.0.1:59390";
  await page.route(target + "/**", async (route) => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (file === "host.html") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><iframe sandbox="allow-scripts" title="Exported app"></iframe>
          <script>
          const frame = document.querySelector("iframe");
          const data = new Map();
          frame.onload = () => {
            const {port1, port2} = new MessageChannel();
            const send = (message) => port1.postMessage(JSON.stringify(message));
            port1.onmessage = ({ data: request }) => {
              const { id, method, args: [key, value] } = JSON.parse(request);
              let result = { found: false };
              if (method === "storage.set") { data.set(key, value); result = true; }
              if (method === "storage.get" && data.has(key)) result = { found: true, value: data.get(key) };
              send({ type: "response", id, ok: true, result });
            };
            frame.contentWindow.postMessage({ type: "slapps:connect", version: 1 }, "*", [port2]);
            send({ type: "connected", version: 1 });
          };
          frame.src = "./index.html";
          </script>`,
      });
    }
    const entry = zip.file(file);
    if (!entry) return route.fulfill({ status: 404 });
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: file.endsWith(".js") ? "text/javascript" : "text/html",
      body: await entry.async("nodebuffer"),
    });
  });
  await page.goto(target + "/index.html");
  await expect(page.locator("p[role=status]")).toHaveText("SDK_UNAVAILABLE");
  await page.goto(target + "/host.html");
  const frame = page.frameLocator('iframe[title="Exported app"]');
  await expect(frame.locator("p[role=status]")).toHaveText("Ready");
  await fixtures[0].write(frame);
  await fixtures[0].verify(frame, true);
});

test("fixtures surface unavailable storage without reporting saved data", async ({
  page,
}) => {
  await page.route("**/__slapps_storage/rpc", (route) => route.abort());
  await page.goto("/");
  await waitForAppReady(page);
  for (const { name } of fixtures) {
    await newProject(page, await loadFixture(name), name);
    await expect(preview(page).locator("p[role=status]")).toHaveText(
      "STORAGE_UNAVAILABLE",
    );
    const action = {
      habits: "Add habit",
      subscriptions: "Add subscription",
      game: "Start round",
    }[name]!;
    await expect(
      preview(page).getByRole("button", { name: action }),
    ).toBeDisabled();
  }
});

test("waits for existing data on reopen and reports a failed write without changing it", async ({ page }) => {
  await page.goto("/");
  await waitForAppReady(page);
  const app = await newProject(page, await loadFixture("habits"), "Habit storage delay");
  const frame = preview(page);
  const add = frame.getByRole("button", { name: "Add habit" });
  const name = frame.getByLabel("Habit name");
  await ready(page);
  await name.fill("Read 10 pages");
  await add.click();
  await expect(frame.getByRole("status")).toHaveText("Saved");
  await expect(frame.getByText("Read 10 pages", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Back to my apps", exact: true }).click();

  let releaseRead!: () => void;
  const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
  const requests: string[] = [];
  await page.route("**/__slapps_storage/rpc", async (route) => {
    const { method } = route.request().postDataJSON();
    requests.push(method);
    if (method === "storage.get") {
      await readGate;
      await route.continue();
    } else await route.abort();
  });
  const open = () => page.locator(`[data-project-id="${app}"]`)
    .getByRole("button", { name: "Run app", exact: true }).click();
  try {
    await open();
    await expect.poll(() => requests).toEqual(["storage.get"]);
    await expect(add).toBeDisabled();
  } finally {
    releaseRead();
  }
  await ready(page);
  await expect(frame.getByText("Read 10 pages", { exact: false })).toBeVisible();
  expect(requests).toEqual(["storage.get"]);

  await name.fill("Uncommitted habit");
  await add.click();
  await expect(frame.getByRole("status")).toHaveText("STORAGE_UNAVAILABLE");
  await expect(frame.getByText("Uncommitted habit", { exact: false })).toHaveCount(0);
  await page.reload();
  await waitForAppReady(page);
  await open();
  await ready(page);
  await expect(frame.getByRole("listitem")).toHaveCount(1);
  await expect(frame.getByText("Read 10 pages", { exact: false })).toBeVisible();
  expect(requests).toEqual(["storage.get", "storage.set", "storage.get"]);
});

async function freePort(host: string) {
  const socket = createServer();
  socket.listen(0, host);
  await once(socket, "listening");
  const address = socket.address();
  if (!address || typeof address === "string")
    throw new Error("Missing test port.");
  await new Promise<void>((done) => socket.close(() => done()));
  return address.port;
}

test("all three fixture records survive restarting both local servers", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "slapps-restart-"));
  const [builder, runtime] = await Promise.all([
    freePort("localhost"),
    freePort("127.0.0.1"),
  ]);
  const builderUrl = "http://localhost:" + builder;
  const runtimeUrl = "http://127.0.0.1:" + runtime;
  await context.route("**/*", (route) =>
    [builderUrl, runtimeUrl].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.fallback(),
  );
  let stop: (() => Promise<void>) | undefined;
  async function start() {
    const child = spawn(process.execPath, ["scripts/serve.mjs"], {
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        SLAPPS_BUILDER_PORT: String(builder),
        SLAPPS_RUNTIME_PORT: String(runtime),
        SLAPPS_STORAGE_DIR: directory,
      },
    });
    const dead = once(child, "exit");
    stop = async () => {
      if (child.exitCode === null) child.kill();
      await dead;
    };
    await expect
      .poll(
        async () => {
          const request = await fetch(builderUrl).catch(() => undefined);
          return request?.ok;
        },
        { timeout: 15_000 },
      )
      .toBe(true);
  }
  try {
    await start();
    await page.goto(builderUrl);
    await waitForAppReady(page);
    const projects = [];
    for (const fixture of fixtures) {
      const id = await newProject(
        page,
        await loadFixture(fixture.name),
        fixture.name,
      );
      await ready(page);
      await fixture.write(preview(page));
      await fixture.verify(preview(page), true);
      projects.push({ id, fixture });
    }
    await stop!();
    await start();
    await page.reload();
    await waitForAppReady(page);
    for (const { id, fixture } of projects) {
      await page.evaluate(async (activeId) => {
        const path = "/src/store/conversation.ts";
        const { useConversationStore } = await import(path);
        useConversationStore.getState().switchConversation(activeId);
      }, id);
      if (await page.getByRole("heading", { name: "My apps" }).isVisible())
        await openActiveProject(page);
      await ready(page);
      await fixture.verify(preview(page), true);
    }
  } finally {
    await stop?.();
  }
});
