import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { localPorts } from "../scripts/local-ports.mjs";

const { builderPort, runtimePort } = localPorts();
const builder = "http://localhost:" + builderPort;
const runtime = "http://127.0.0.1:" + runtimePort;
const frame = (page: Page) =>
  page.frameLocator('iframe[sandbox="allow-scripts"]');
const card = (page: Page, name: string) =>
  page
    .locator("[data-project-id]")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test.beforeEach(async ({ context }) => {
  await context.route("**/*", (route) =>
    [builder, runtime].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort("blockedbyclient"),
  );
});

async function importZip(page: Page, name: string, buffer: Buffer) {
  await button(page, "Import project").click();
  const dialog = page.getByRole("dialog", { name: "Import project" });
  await dialog.locator('input[accept*="application/zip"]').setInputFiles({
    name: name + ".zip",
    mimeType: "application/zip",
    buffer,
  });
  await dialog
    .getByRole("button", { name: "Import project", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
}

async function fixtureZip(file: string, text: string) {
  const zip = new JSZip();
  zip.file(file, text);
  return zip.generateAsync({ type: "nodebuffer" });
}

function sse(delta: unknown, finishReason: string | null = null) {
  return `data: ${JSON.stringify({
    id: "ux-fixture",
    object: "chat.completion.chunk",
    model: "fixture-model",
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

async function mockModel(page: Page) {
  const requests: string[] = [];
  let releaseInspection!: () => void;
  const inspection = new Promise<void>((resolve) => {
    releaseInspection = resolve;
  });
  let releaseWrite!: () => void;
  const write = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  await page.route("**/product-model/v1/models", (route) =>
    route.fulfill({
      json: { data: [{ id: "fixture-model" }, { id: "fixture-compact" }] },
    }),
  );
  await page.route("**/product-model/v1/chat/completions", async (route) => {
    const request = route.request().postDataJSON();
    requests.push(JSON.stringify(request));
    const round = requests.length;
    if (round === 1) await inspection;
    if (round === 2) await write;
    const tool =
      round === 1
        ? { name: "list_files", args: {} }
        : round === 2 || round === 4
          ? {
              name: "write_file",
              args: {
                path: "index.html",
                content: `<!doctype html><meta charset="utf-8"><title>${round === 2 ? "Weekly planner &amp; notes" : "Weekend planner"}</title><h1>${round === 2 ? "Weekly planner" : "Weekend planner"}</h1>`,
              },
            }
          : undefined;
    const body = tool
      ? sse({
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: "fixture-tool-" + round,
              type: "function",
              function: {
                name: tool.name,
                arguments: JSON.stringify(tool.args),
              },
            },
          ],
        }) + sse({}, "tool_calls")
      : sse({ role: "assistant", content: "Planner changes complete." }) +
        sse({}, "stop");
    await route.fulfill({
      contentType: "text/event-stream",
      body: body + "data: [DONE]\n\n",
    });
  });
  return { requests, releaseInspection, releaseWrite };
}

test("creates from the first-launch prompt, edits with AI and CodeMirror, rolls back and round-trips ZIP", async ({
  page,
}) => {
  const model = await mockModel(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "What will you create?" }),
  ).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    page.getByText(
      "Your apps will appear here after you create or import them.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Task manager", exact: true }).click();
  const idea = page.getByRole("textbox", { name: "App idea" });
  await expect(idea).toHaveValue(/personal task manager/);
  await idea.fill("Build a weekly planner");
  await button(page, "Set up AI model").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  const key = settings.getByLabel("API Key", { exact: true });
  await expect(key).toHaveAttribute("type", "password");
  await settings
    .getByLabel("API Base URL", { exact: true })
    .fill(builder + "/product-model");
  await key.fill("fixture-only");
  await settings.getByRole("combobox", { name: "Model Name" }).click();
  await page
    .getByRole("option", { name: "fixture-model", exact: true })
    .click();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(idea).toHaveValue("Build a weekly planner");
  await button(page, "AI model: fixture-model").click();
  await page
    .getByRole("menuitemradio", { name: "fixture-compact", exact: true })
    .click();
  await page.locator('input[type="file"][accept^="text/"]').setInputFiles({
    name: "planner-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Include weekday labels."),
  });
  await expect(
    page.getByText("planner-notes.txt", { exact: true }),
  ).toBeVisible();
  await button(page, "Create app").click();
  try {
    await expect(
      page.getByText("Preparing your request…", { exact: true }),
    ).toBeVisible();
    model.releaseInspection();
    await expect(
      page.getByText("Inspecting project files…", { exact: true }),
    ).toBeVisible();
  } finally {
    model.releaseInspection();
    model.releaseWrite();
  }
  await expect(
    frame(page).getByRole("heading", { name: "Weekly planner" }),
  ).toBeVisible();
  await expect(
    page.getByText("Request finished", { exact: true }),
  ).toBeVisible();
  expect(model.requests[0]).toContain("fixture-compact");
  expect(model.requests[0]).toContain("Include weekday labels.");
  await button(page, "Back to my apps").click();
  const listing = page.locator("[data-project-id]");
  await expect(listing).toHaveCount(1);
  await expect(listing.getByRole("heading")).toHaveText("Weekly planner & notes");
  await expect(listing.locator("time")).toBeVisible();
  await listing.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByPlaceholder("Describe a change…")
    .fill("Switch it to a weekend planner.");
  await button(page, "Send").click();
  await expect(
    frame(page).getByRole("heading", { name: "Weekend planner" }),
  ).toBeVisible();
  await expect(
    page.getByText("Request finished", { exact: true }),
  ).toBeVisible();

  await button(page, "Code").click();
  const editor = page.locator(".cm-content");
  await expect(editor).toHaveAttribute("aria-label", "index.html");
  await editor.press("Control+a");
  await page.keyboard.insertText("<!doctype html><h1>Manual planner</h1>");
  await expect(
    page.getByText("Sources saved locally", { exact: true }),
  ).toBeVisible();
  await button(page, "Preview").click();
  await expect(
    frame(page).getByRole("heading", { name: "Manual planner" }),
  ).toBeVisible();
  await button(page, "Open snapshot history").click();
  const history = page.getByRole("dialog", { name: "Snapshot History" });
  const prior = history.getByRole("button", { name: "Restore this snapshot" });
  await expect(prior.first()).toBeVisible();
  await prior.nth(1).click();
  await button(page, "Confirm Rollback").click();
  await expect(
    frame(page).getByRole("heading", { name: "Weekly planner" }),
  ).toBeVisible();
  await button(page, "Download project").click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download source" }).click();
  const bytes = await readFile(await (await download).path());
  expect(
    await (await JSZip.loadAsync(bytes)).file("index.html")?.async("string"),
  ).toContain("Weekly planner");
  await button(page, "Back to my apps").click();
  await page.reload();
  await expect(listing.getByRole("heading")).toHaveText("Weekly planner & notes");
  expect(model.requests).toHaveLength(5);
  await importZip(page, "Restored planner", bytes);
  await expect(
    frame(page).getByRole("heading", { name: "Weekly planner" }),
  ).toBeVisible();
  await button(page, "Back to my apps").click();
  await expect(page.locator("[data-project-id]")).toHaveCount(2);
});

async function storageToken(response: ReturnType<Page["waitForResponse"]>) {
  return (await (await response).json()).result.token as string;
}

function nextStorageSession(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.url().endsWith("/__slapps_storage/start") && response.ok(),
  );
}

async function expectRetiredSession(page: Page, token: string) {
  await expect
    .poll(() =>
      page.evaluate(async (token) => {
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
      }, token),
    )
    .toBe(401);
}

test("runs and edits one sandboxed app with the same profile and retires iframe sessions", async ({
  page,
}) => {
  const html = await readFile("e2e/fixtures/storage/habits/index.html", "utf8");
  await page.goto("/");
  const first = nextStorageSession(page);
  await importZip(page, "Daily habits", await fixtureZip("index.html", html));
  const retired = await storageToken(first);
  await expect(
    frame(page).getByRole("button", { name: "Add habit" }),
  ).toBeEnabled();
  await page.getByText("App data", { exact: true }).click();
  await page.getByText("Diagnostics · experimental", { exact: true }).click();
  await page.getByLabel("Storage profile").selectOption("B");
  await expectRetiredSession(page, retired);
  await expect(
    frame(page).getByRole("button", { name: "Add habit" }),
  ).toBeEnabled();
  const play = nextStorageSession(page);
  await button(page, "Run app").click();
  const playerToken = await storageToken(play);
  await expect(page.getByTestId("app-player")).toBeVisible();
  await expect(page.getByTestId("view-toolbar")).toHaveCount(0);
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(page.locator("iframe")).toHaveAttribute(
    "referrerpolicy",
    "no-referrer",
  );
  expect(
    new URL((await page.locator("iframe").getAttribute("src"))!).origin,
  ).toBe(runtime);
  const canReadParent = await frame(page)
    .locator("body")
    .evaluate(() => {
      try {
        return Boolean(window.parent.document.body);
      } catch {
        return false;
      }
    });
  expect(canReadParent).toBe(false);
  await frame(page).getByLabel("Habit name").fill("Read 12 pages");
  await frame(page).getByRole("button", { name: "Add habit" }).click();
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toBeVisible();
  const editing = nextStorageSession(page);
  await button(page, "Edit").click();
  await expectRetiredSession(page, playerToken);
  const editorToken = await storageToken(editing);
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toBeVisible();
  await button(page, "Back to my apps").click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expectRetiredSession(page, editorToken);
  await card(page, "Daily habits")
    .getByRole("button", { name: "Run app" })
    .click();
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toBeVisible();
  await button(page, "Restart app").click();
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toBeVisible();
  await page.getByText("App data", { exact: true }).click();
  await button(page, "Show usage").click();
  await expect(page.getByText(/1 keys .* bytes/)).toBeVisible();
  const exported = page.waitForEvent("download");
  await button(page, "Export data").click();
  expect(await readFile(await (await exported).path(), "utf8")).toContain(
    "Read 12 pages",
  );
  await button(page, "Back to my apps").click();

  await card(page, "Daily habits")
    .getByRole("button", { name: "App actions" })
    .click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = card(page, "Copy of Daily habits");
  await expect(copy).toBeVisible();
  expect(await copy.getAttribute("data-project-id")).not.toBe(
    await card(page, "Daily habits").getAttribute("data-project-id"),
  );
  await copy.getByRole("button", { name: "Run app" }).click();
  await expect(
    frame(page).getByRole("button", { name: "Add habit" }),
  ).toBeEnabled();
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toHaveCount(0);
  await button(page, "Back to my apps").click();
  await copy.getByRole("button", { name: "App actions" }).click();
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  const title = copy.getByRole("textbox", { name: "Rename" });
  await title.fill("Trial copy");
  await title.press("Enter");
  await card(page, "Trial copy")
    .getByRole("button", { name: "App actions" })
    .click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(card(page, "Trial copy")).toHaveCount(0);
  await page.reload();
  await card(page, "Daily habits")
    .getByRole("button", { name: "Run app" })
    .click();
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toBeVisible();
  await page.getByText("App data", { exact: true }).click();
  await button(page, "Delete data").click();
  await button(page, "Confirm deletion").click();
  await expect(
    frame(page).getByRole("button", { name: "Add habit" }),
  ).toBeEnabled();
  await expect(
    frame(page).getByText("Read 12 pages", { exact: false }),
  ).toHaveCount(0);
});

test("keeps key actions visible at the four viewport sizes and switches language and theme on mobile", async ({
  page,
}) => {
  await page.goto("/");
  const noOverflow = () =>
    expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.body.scrollWidth <= innerWidth,
        ),
      )
      .toBe(true);
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole("textbox", { name: "App idea" })).toBeVisible();
    await expect(button(page, "Import project")).toBeVisible();
    await noOverflow();
  }
  const settings = button(page, "Settings");
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await settings.click();
  await page.getByRole("tab", { name: "Appearance" }).click();
  await button(page, "Dark").click();
  await button(page, "Русский").click();
  await button(page, "Save").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(
    page.getByRole("heading", { name: "Что создадим?" }),
  ).toBeVisible();
  await button(page, "Начать с кода").click();
  await expect(
    page.getByRole("textbox", { name: "Что изменить в приложении?" }),
  ).toBeVisible();
  await button(page, "Приложение").click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await button(page, "Предпросмотр").click();
  await expect(
    frame(page).getByRole("heading", { name: "Static app" }),
  ).toBeVisible();
  await noOverflow();
  await button(page, "Запустить").click();
  await expect(page.getByTestId("app-player")).toBeVisible();
  await button(page, "Ещё").click();
  await expect(
    page.getByText("Приложение не использует управляемое хранилище."),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page, "К моим приложениям").click();
  await button(page, "Настройки").click();
  await page.getByRole("tab", { name: "Оформление" }).click();
  await button(page, "中文").click();
  await button(page, "Светлая").click();
  await button(page, "Сохранить").click();
  await expect(
    page.getByRole("heading", { name: "你想创建什么？" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await noOverflow();
});

test("keeps the creation draft and preserves a mobile preview across chat switches", async ({
  page,
}) => {
  await page.goto("/");
  const project = "Weekly planning and household budget";
  await importZip(
    page,
    project,
    await fixtureZip(
      "index.html",
      '<label>Sample value <input value="1"></label>',
    ),
  );
  await button(page, "Back to my apps").click();

  const idea = page.getByRole("textbox", { name: "App idea" });
  await idea.fill("My unsent draft");
  await button(page, "Task manager").click();
  await expect(idea).toHaveValue(/^My unsent draft\n\n.*personal task manager/);
  const draft = await idea.inputValue();
  await page.locator('input[type="file"][accept^="text/"]').setInputFiles({
    name: "draft-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Draft attachment"),
  });
  await expect(
    page.getByText("draft-notes.txt", { exact: true }),
  ).toBeVisible();
  await card(page, project).getByRole("button", { name: "Run app" }).click();
  await expect(page.getByTestId("app-player")).toBeVisible();
  await button(page, "Back to my apps").click();
  await expect(idea).toHaveValue(draft);
  await expect(
    page.getByText("draft-notes.txt", { exact: true }),
  ).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await card(page, project).getByRole("button", { name: "Edit" }).click();
  await button(page, "App workspace").click();
  const value = frame(page).getByRole("textbox", { name: "Sample value" });
  await value.fill("27");
  const firstFrame = await page.locator("iframe").getAttribute("src");
  await button(page, "AI chat").click();
  await expect(page.locator("iframe")).not.toBeVisible();
  await button(page, "App workspace").click();
  await expect(value).toHaveValue("27");
  await expect(page.locator("iframe")).toHaveAttribute("src", firstFrame!);
  await expect(button(page, "Run app")).toBeVisible();
  expect(
    (await button(page, "Run app").boundingBox())?.height,
  ).toBeGreaterThanOrEqual(44);
  await button(page, "More actions").click();
  await expect(
    page.getByRole("menuitem", { name: "Download source" }),
  ).toBeVisible();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "More actions")).toBeFocused();
  await button(page, "Back to my apps").click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(idea).toHaveValue(draft);
});

test("offers recovery for unsupported imports and when the local runtime goes offline", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Import project").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[accept*="application/zip"]').setInputFiles({
    name: "server-app.zip",
    mimeType: "application/zip",
    buffer: await fixtureZip("package.json", '{"scripts":{"build":"vite"}}'),
  });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Import project", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.route(runtime + "/snapshots", (route) => route.abort());
  await button(page, "Start with code").click();
  await button(page, "Preview").click();
  await expect(page.getByRole("alert")).toContainText(
    "The preview couldn't start",
  );
  await page.unroute(runtime + "/snapshots");
  await button(page, "Try again").click();
  await expect(
    frame(page).getByRole("heading", { name: "Static app" }),
  ).toBeVisible();
});
