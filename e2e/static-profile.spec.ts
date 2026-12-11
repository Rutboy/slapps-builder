import { localPorts } from "../scripts/local-ports.mjs";
import { expect, test, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { openActiveProject, waitForAppReady } from "./helpers/app-ready";
import type { useConversationStore } from "../src/store/conversation";
import type { useSettingsStore } from "../src/store/settings";

const preview = (page: Page) =>
  page.frameLocator('iframe[title="Static preview"]');
const mode = (page: Page, name: "Code" | "Preview") =>
  page.getByRole("button", { name, exact: true }).last();
const { builderPort, runtimePort } = localPorts();
const localOrigins = [
  "http://localhost:" + builderPort,
  "http://127.0.0.1:" + runtimePort,
];
const fixtureRoot = path.resolve("e2e/fixtures/static");

test.beforeEach(async ({ context }) => {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return localOrigins.includes(url.origin)
      ? route.continue()
      : route.abort("blockedbyclient");
  });
});

async function openBuilder(page: Page) {
  await page.goto("/");
  await waitForAppReady(page);
  await page.evaluate(async () => {
    const settings = "/src/store/settings/index.ts";
    const store: typeof useSettingsStore = (await import(settings))
      .useSettingsStore;
    store.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
  });
  const app = page.getByRole("button", {
    name: "Start with code",
    exact: true,
  });
  const hasProject = await page.locator("[data-project-id]").count();
  if (hasProject) await openActiveProject(page);
  else await app.click();
  const panel = page.getByRole("button", {
    name: "App workspace",
    exact: true,
  });
  if (await panel.isVisible()) await panel.click();
  await mode(page, "Preview").click();
}

async function editFile(page: Page, file: string, text: string) {
  await page.getByRole("button", { name: file, exact: true }).click();
  const editor = page.locator(".cm-content");
  await expect(editor).toHaveAttribute("aria-label", file);
  await editor.press("Control+a");
  await page.keyboard.insertText(text);
  await expect(editor).toContainText(text.trim().split("\n").at(-1)!);
}

async function stageImport(page: Page, name: string, zip: JSZip) {
  await page
    .getByRole("button", { name: "Add attachment", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Upload project", exact: true })
    .click();
  await page.locator('input[accept*="application/zip"]').setInputFiles({
    name: name + ".zip",
    mimeType: "application/zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  });
}

async function openImport(page: Page, name: string, zip: JSZip) {
  await stageImport(page, name, zip);
  const button = page.getByRole("button", {
    name: "Import project",
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.click();
}

test("opens an editable three-file project and creates and deletes a file through the tree", async ({
  page,
}) => {
  await openBuilder(page);
  await expect(
    preview(page).getByRole("heading", { name: "Static app" }),
  ).toBeVisible();
  await preview(page).getByRole("button", { name: "Count: 0" }).click();
  await expect(
    preview(page).getByRole("button", { name: "Count: 1" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reload preview", exact: true })
    .click();
  await expect(
    preview(page).getByRole("button", { name: "Count: 0" }),
  ).toBeVisible();
  await mode(page, "Code").click();
  await expect(page.locator(".cm-content")).toContainText("Static app");
  await page.getByRole("button", { name: /new file/i }).click();
  const name = page.getByPlaceholder("filename.js");
  await name.fill("note.json");
  await name.press("Enter");
  await expect(page.locator(".cm-content")).toHaveAttribute(
    "aria-label",
    "note.json",
  );
  await page
    .getByRole("button", { name: "note.json", exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "note.json", exact: true }),
  ).toHaveCount(0);
});

for (const [fixture, title] of [
  ["calculator", "Calculator"],
  ["multipage", "Trail guide"],
  ["game", "Dot catcher"],
] as const) {
  test(`${fixture}: imported, edited, reloaded and exported through Builder`, async ({
    page,
  }) => {
    const unexpected: string[] = [];
    page.on("request", (request) => {
      if (
        request.url().includes("codesandbox") ||
        request.url().includes("nodebox")
      )
        unexpected.push(request.url());
    });
    await openBuilder(page);
    const directory = path.join(fixtureRoot, fixture);
    const zip = new JSZip();
    for (const file of await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile()) continue;
      const source = path.join(file.parentPath, file.name);
      zip.file(
        path.relative(directory, source).replaceAll("\\", "/"),
        await readFile(source),
      );
    }
    await openImport(page, fixture, zip);
    const frame = preview(page);
    await expect(frame.getByRole("heading", { name: title })).toBeVisible();
    if (fixture === "calculator") {
      await expect(frame.getByLabel("Total")).toHaveText("10.00");
      await frame.getByLabel("Quantity").fill("3");
      await expect(frame.getByLabel("Total")).toHaveText("15.00");
    } else if (fixture === "multipage") {
      await expect(frame.getByText("4 km")).toBeVisible();
      await frame.getByRole("link", { name: "Trail details" }).click();
      await expect(
        frame.getByRole("heading", { name: "Trail details" }),
      ).toBeVisible();
      await expect(frame.getByText("4 km")).toBeVisible();
      await expect
        .poll(() =>
          frame
            .getByRole("img")
            .evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBe(1);
    } else {
      const board = frame.getByLabel("Game field");
      await board.focus();
      await page.keyboard.down("ArrowRight");
      await expect(frame.locator("#score")).toHaveText("1");
      await page.keyboard.up("ArrowRight");
      await frame.getByRole("button", { name: "Restart" }).click();
      await expect(frame.locator("#score")).toHaveText("0");
    }
    await mode(page, "Code").click();
    const html = (
      await readFile(path.join(directory, "index.html"), "utf8")
    ).replace(`<h1>${title}</h1>`, `<h1>${title} edited</h1>`);
    const css =
      (await readFile(path.join(directory, "style.css"), "utf8")) +
      "\nbody { background-color: rgb(210, 230, 240); }\n";
    let javascript =
      (await readFile(path.join(directory, "script.js"), "utf8")) +
      '\ndocument.body.dataset.manual = "saved";\n';
    const modulePath =
      fixture === "multipage"
        ? await page.evaluate(async () => {
            const storeUrl = "/src/store/conversation.ts";
            const store: typeof useConversationStore = (await import(storeUrl))
              .useConversationStore;
            const state = store.getState();
            return state.conversations[state.activeId!].assets![
              "images/trail.gif"
            ].modulePath;
          })
        : undefined;
    if (modulePath)
      javascript =
        `import marker from "./${modulePath}";\ndocument.querySelector("img").src = marker;\n` +
        javascript;
    await editFile(page, "index.html", html);
    await editFile(page, "style.css", css);
    await editFile(page, "script.js", javascript);
    await mode(page, "Preview").click();
    const verify = async () => {
      await expect(
        frame.getByRole("heading", { name: title + " edited" }),
      ).toBeVisible();
      await expect(frame.locator("body")).toHaveCSS(
        "background-color",
        "rgb(210, 230, 240)",
      );
      await expect(frame.locator("body")).toHaveAttribute(
        "data-manual",
        "saved",
      );
      if (modulePath)
        await expect
          .poll(() =>
            frame
              .getByRole("img")
              .evaluate((image: HTMLImageElement) => image.naturalWidth),
          )
          .toBe(1);
    };
    await verify();
    await page.reload();
    await waitForAppReady(page);
    await openActiveProject(page);
    await verify();
    await mode(page, "Code").click();
    await page
      .getByRole("button", { name: "Download project", exact: true })
      .click();
    const pending = page.waitForEvent("download");
    await page
      .getByRole("menuitem", { name: "Download source", exact: true })
      .click();
    const downloaded = await pending;
    const archive = await JSZip.loadAsync(
      await readFile((await downloaded.path())!),
    );
    for (const [file, expected] of [
      ["index.html", html],
      ["style.css", css],
      ["script.js", javascript],
    ]) {
      const actual = await archive.file(file)!.async("string");
      expect(actual.replaceAll("\r\n", "\n"), file).toBe(
        expected.replaceAll("\r\n", "\n"),
      );
    }
    if (fixture === "multipage") {
      expect(
        await archive.file("images/trail.gif")!.async("nodebuffer"),
      ).toEqual(await readFile(path.join(directory, "images/trail.gif")));
      expect(
        await archive.file("pages/details.html")!.async("string"),
      ).toContain("../script.js");
      expect(await archive.file(modulePath!)!.async("string")).toContain(
        'new URL("../../images/trail.gif", import.meta.url)',
      );
    }
    expect(unexpected).toEqual([]);
  });
}

test("sandbox blocks parent access and external fetch, and reports a JavaScript error", async ({
  page,
}) => {
  await openBuilder(page);
  await mode(page, "Code").click();
  await editFile(
    page,
    "script.js",
    `
const results = document.body.dataset;
try { void parent.document; results.parentAccess = "allowed"; }
catch { results.parentAccess = "blocked"; }
try { void localStorage.length; results.storage = "allowed"; }
catch { results.storage = "blocked"; }
results.popup = window.open("about:blank") ? "allowed" : "blocked";
try { top.location.href = location.href; results.topNavigation = "allowed"; }
catch { results.topNavigation = "blocked"; }
addEventListener("securitypolicyviolation", (event) => {
  if (event.effectiveDirective === "connect-src") results.csp = event.effectiveDirective;
});
fetch("https://example.invalid/synthetic").then(
  () => { results.external = "allowed"; },
  () => { results.external = "blocked"; }
);
setTimeout(() => { throw new Error("Synthetic preview error"); }, 20);
`,
  );
  await mode(page, "Preview").click();
  const body = preview(page).locator("body");
  await expect(body).toHaveAttribute("data-parent-access", "blocked");
  await expect(body).toHaveAttribute("data-storage", "blocked");
  await expect(body).toHaveAttribute("data-popup", "blocked");
  await expect(body).toHaveAttribute("data-top-navigation", "blocked");
  await expect(body).toHaveAttribute("data-external", "blocked");
  await expect(body).toHaveAttribute("data-csp", "connect-src");
  const errors = page.getByRole("log", { name: "JavaScript errors" });
  await expect(errors).toContainText("Synthetic preview error");
  await page.evaluate(() =>
    window.postMessage(
      {
        type: "static-runtime-error",
        snapshot: "untrusted",
        message: "Invalid sender",
      },
      location.origin,
    ),
  );
  await expect(errors).not.toContainText("Invalid sender");
});

test("allows a local PNG blob in the sandbox and rejects blob scripts and fetches", async ({
  page,
}) => {
  await openBuilder(page);
  await mode(page, "Code").click();
  await editFile(page, "script.js", `
const results = document.body.dataset;
const pixels = document.createElement("canvas");
pixels.width = 2;
pixels.height = 1;
pixels.toBlob(async (png) => {
  const url = URL.createObjectURL(png);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    results.png = image.naturalWidth + "x" + image.naturalHeight;
  } catch { results.png = "blocked"; }
  try { await fetch(url); results.blobFetch = "allowed"; }
  catch { results.blobFetch = "blocked"; }
  URL.revokeObjectURL(url);
}, "image/png");
const script = document.createElement("script");
const scriptUrl = URL.createObjectURL(new Blob([
  'document.body.dataset.blobScript = "ran";',
], { type: "text/javascript" }));
script.src = scriptUrl;
script.addEventListener("load", () => URL.revokeObjectURL(scriptUrl));
script.addEventListener("error", () => {
  results.blobScript = "blocked";
  URL.revokeObjectURL(scriptUrl);
});
document.head.append(script);
`);
  await mode(page, "Preview").click();
  const body = preview(page).locator("body");
  await expect(body).toHaveAttribute("data-blob-script", "blocked");
  await expect(body).toHaveAttribute("data-blob-fetch", "blocked");
  await expect(body).toHaveAttribute("data-png", "2x1");
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
});

test("refuses a ZIP that requires a framework or build", async ({ page }) => {
  await openBuilder(page);
  const zip = new JSZip();
  zip.file("index.html", "<h1>Package project</h1>");
  zip.file("package.json", JSON.stringify({ dependencies: { react: "19" } }));
  await stageImport(page, "framework", zip);
  await expect(
    page.getByRole("button", { name: "Import project", exact: true }),
  ).toBeDisabled();
  await page.getByText("View error details", { exact: true }).click();
  await expect(
    page.getByText("Unsupported file in the static profile: package.json"),
  ).toBeVisible();
});

test("the existing agent reads manual edits, patches the same files, and creates a restorable checkpoint", async ({
  page,
}) => {
  await openBuilder(page);
  await mode(page, "Code").click();
  await editFile(
    page,
    "style.css",
    "body { color: rgb(36, 75, 96); }\n/* manual-marker */\n",
  );
  await page.evaluate(async () => {
    const settingsUrl = "/src/store/settings/index.ts";
    const conversationUrl = "/src/store/conversation.ts";
    const snapshotsUrl = "/src/lib/utils/snapshot-helpers.ts";
    const settings: typeof useSettingsStore = (await import(settingsUrl))
      .useSettingsStore;
    const conversations: typeof useConversationStore = (
      await import(conversationUrl)
    ).useConversationStore;
    settings.setState((state) => ({
      ai: {
        ...state.ai,
        apiType: "openai-compatible",
        model: "fixture-model",
        apiKey: "synthetic-only",
        apiBaseUrl: location.origin + "/v1",
      },
    }));
    const conversation = conversations.getState();
    conversation.renameConversation(
      conversation.activeId!,
      "Static agent test",
    );
    conversation.setMessages([
      { role: "user", content: "Baseline request" },
      { role: "assistant", content: "Baseline checkpoint" },
    ]);
    (await import(snapshotsUrl)).createSnapshotForCurrentState();
  });
  let rounds = 0;
  await page.route("**/v1/chat/completions", async (route) => {
    const request = route.request().postDataJSON();
    if (!request.tools) {
      await route.fulfill({
        json: {
          id: "fixture-title",
          object: "chat.completion",
          model: "fixture-model",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Static fixture" },
              finish_reason: "stop",
            },
          ],
        },
      });
      return;
    }
    const tools = request.tools
      .map((tool: { function: { name: string } }) => tool.function.name)
      .sort();
    expect(tools).toEqual([
      "delete_file",
      "list_files",
      "move_file",
      "patch_file",
      "read_files",
      "rename_file",
      "search_in_files",
      "write_file",
    ]);
    expect(JSON.stringify(request.messages)).toContain("vanilla JavaScript");
    const frame = (delta: unknown, finishReason: string | null = null) =>
      "data: " +
      JSON.stringify({
        id: "fixture-completion",
        object: "chat.completion.chunk",
        model: "fixture-model",
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      }) +
      "\n\n";
    const tool = (id: string, name: string, args: unknown) =>
      frame({
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id,
            type: "function",
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      }) + frame({}, "tool_calls");
    let response: string;
    switch (++rounds) {
      case 1:
        response = tool("read-manual", "read_files", {
          paths: ["index.html", "style.css"],
        });
        break;
      case 2:
        expect(JSON.stringify(request.messages)).toContain("manual-marker");
        response = tool("bad-package", "write_file", {
          path: "package.json",
          content: "{}",
        });
        break;
      case 3:
        expect(JSON.stringify(request.messages)).toContain(
          "Unsupported file in the static profile",
        );
        response = tool("removed-tool", "manage_dependencies", {
          package_json: "{}",
        });
        break;
      case 4:
        expect(JSON.stringify(request.messages)).toContain(
          "not permitted by policy",
        );
        response = tool("new-file", "write_file", {
          path: "notes/agent.json",
          content: '{"saved":true}',
        });
        break;
      case 5:
        expect(JSON.stringify(request.messages)).toContain("notes/agent.json");
        response = tool("patch-heading", "patch_file", {
          path: "index.html",
          patches: [
            {
              search: "<h1>Static app</h1>",
              replace: "<h1>Agent updated</h1>",
            },
          ],
        });
        break;
      default:
        response =
          frame({ role: "assistant", content: "Mock edit complete." }) +
          frame({}, "stop");
    }
    await route.fulfill({
      contentType: "text/event-stream",
      body: response + "data: [DONE]\n\n",
    });
  });
  await mode(page, "Preview").click();
  await page
    .getByPlaceholder("Describe a change…")
    .fill("Update the heading only");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Mock edit complete.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    preview(page).getByRole("heading", { name: "Agent updated" }),
  ).toBeVisible();
  await expect(preview(page).locator("body")).toHaveCSS(
    "color",
    "rgb(36, 75, 96)",
  );
  expect(rounds).toBe(6);
  await page.getByRole("button", { name: "Open snapshot history" }).click();
  const history = page.getByRole("dialog", { name: "Snapshot History" });
  await expect(history.getByText("Update the heading only")).toBeVisible();
  await history
    .getByRole("button", { name: "Restore this snapshot" })
    .last()
    .click();
  await page
    .getByRole("button", { name: "Confirm Rollback", exact: true })
    .click();
  await expect(
    preview(page).getByRole("heading", { name: "Static app" }),
  ).toBeVisible();
  await expect(preview(page).locator("body")).toHaveCSS(
    "color",
    "rgb(36, 75, 96)",
  );
});

test("reopens a project written in the stage 1 IndexedDB format", async ({
  page,
}) => {
  await openBuilder(page);
  await page.evaluate(async () => {
    const modulePath = "/src/store/conversation.ts";
    const { flushConversationPersistence } = await import(modulePath);
    await flushConversationPersistence();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("localforage");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const id = "static-stage-01-fixture";
      const record = {
        id,
        title: "Stage 1 fixture",
        template: "static",
        previewMode: "sandpack",
        isProjectInitialized: true,
        activeFile: "nested/message.js",
        messages: [
          { id: "original-message", role: "user", content: "Keep my history" },
        ],
        createdAt: 1,
        updatedAt: 2,
        files: {
          "index.html":
            '<h1 id="output">Loading</h1><script type="module" src="./nested/message.js"></script>',
          "nested/message.js":
            'document.querySelector("#output").textContent = "Restored Stage 1";',
        },
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("keyvaluepairs", "readwrite");
        tx.objectStore("keyvaluepairs").put(
          JSON.stringify({
            version: 7,
            state: { activeId: id, conversations: { [id]: record } },
          }),
          "open-builder-conversations",
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
  await page.reload();
  await waitForAppReady(page);
  await openActiveProject(page);
  await expect(
    preview(page).getByRole("heading", { name: "Restored Stage 1" }),
  ).toBeVisible();
  await expect(page.getByText("Keep my history")).toBeVisible();
  await mode(page, "Code").click();
  await expect(page.locator(".cm-content")).toHaveAttribute(
    "aria-label",
    "nested/message.js",
  );
});

test("offers a source ZIP for a saved framework project without starting its preview", async ({
  page,
}) => {
  await openBuilder(page);
  await page.evaluate(async () => {
    const modulePath = "/src/store/conversation.ts";
    const { useConversationStore, flushConversationPersistence } = await import(
      modulePath
    );
    const store = useConversationStore.getState();
    store.addConversation({
      id: "framework-legacy-fixture",
      title: "Legacy project",
      template: "vite-react-ts",
      previewMode: "sandpack",
      files: { "package.json": "{}", "src/App.tsx": "export const app = 1;" },
      messages: [],
      createdAt: 1,
      updatedAt: 1,
      isProjectInitialized: true,
    });
    await flushConversationPersistence();
  });
  await page.reload();
  await waitForAppReady(page);
  await openActiveProject(page);
  await expect(
    page.getByText(/requires an unsupported runtime or build/),
  ).toBeVisible();
  await expect(page.locator('iframe[title="Static preview"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Download project" }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download source" }).click();
  const zip = await JSZip.loadAsync(
    await readFile(await (await downloaded).path()),
  );
  expect(await zip.file("src/App.tsx")!.async("string")).toBe(
    "export const app = 1;",
  );
});

test("keeps two preview instances active while one publishes a fresh revision", async ({
  page,
  context,
}) => {
  await openBuilder(page);
  const second = await context.newPage();
  await openBuilder(second);
  await expect(
    preview(page).getByRole("button", { name: "Count: 0" }),
  ).toBeVisible();
  await preview(second).getByRole("button", { name: "Count: 0" }).click();
  await page.getByRole("button", { name: "Reload preview" }).click();
  await expect(
    preview(page).getByRole("button", { name: "Count: 0" }),
  ).toBeVisible();
  await expect(
    preview(second).getByRole("button", { name: "Count: 1" }),
  ).toBeVisible();
});

test("opens the static workspace at a mobile browser width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBuilder(page);
  await page.getByRole("button", { name: "Preview screen size" }).click();
  await page
    .getByRole("menuitemradio", { name: "Mobile", exact: true })
    .click();
  await preview(page).getByRole("button", { name: "Count: 0" }).click();
  await expect(
    preview(page).getByRole("button", { name: "Count: 1" }),
  ).toBeVisible();
  await mode(page, "Code").click();
  await expect(page.locator(".cm-content")).toHaveAttribute(
    "aria-label",
    "index.html",
  );
});
