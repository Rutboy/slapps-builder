import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { localPorts } from "./local-ports.mjs";

const before = process.argv.includes("--before");
const phase = before ? "before" : "after";
const root = "tmp/stage-05/" + phase;
const { builderPort, runtimePort } = localPorts();
const builder = "http://localhost:" + builderPort;
const runtime = "http://127.0.0.1:" + runtimePort;
const singleFile = async (name) => ({
  "index.html": await readFile(
    `e2e/fixtures/storage/${name}/index.html`,
    "utf8",
  ),
});
const calculator = Object.fromEntries(
  await Promise.all(
    ["index.html", "style.css", "script.js"].map(async (name) => [
      name,
      await readFile("e2e/fixtures/static/calculator/" + name, "utf8"),
    ]),
  ),
);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL === "msedge" ? "msedge" : undefined,
  args: ["--disable-background-networking"],
});
const context = await browser.newContext({
  locale: "en-US",
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
  serviceWorkers: "block",
});
const page = await context.newPage();
const frame = page.frameLocator('iframe[sandbox="allow-scripts"]');
const button = (name) => page.getByRole("button", { name, exact: true });
const getCard = (title) =>
  page.locator("[data-project-id]").filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

async function capture(name) {
  await page.mouse.move(2, 2);
  const width = await page.evaluate(() => ({
    viewport: globalThis.innerWidth,
    document: globalThis.document.documentElement.scrollWidth,
    body: globalThis.document.body.scrollWidth,
  }));
  expect(Math.max(width.document, width.body)).toBeLessThanOrEqual(
    width.viewport,
  );
  const path = `${root}/${name}.png`;
  await page.screenshot({ path, animations: "disabled" });
  console.log(path);
}

async function setAppearance(theme, language) {
  await page.evaluate(
    async ({ theme, language }) => {
      const { useSettingsStore } = await import("/src/store/settings/index.ts");
      useSettingsStore.setState((state) => ({
        system: { ...state.system, theme, language },
      }));
    },
    { theme, language },
  );
  await expect(page.locator("html")).toHaveClass(
    theme === "dark" ? /dark/ : /^(?!.*dark)/,
  );
}

try {
  await context.route("**/*", (route) =>
    [builder, runtime].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  await page.goto(builder);
  if (before)
    await expect(
      frame.getByRole("heading", { name: "Static app" }),
    ).toBeVisible();
  else
    await expect(
      page.getByRole("heading", { name: "What will you create?" }),
    ).toBeVisible();
  await capture("01-start-light");
  await button("Settings").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await capture("06-settings-light");
  await page.keyboard.press("Escape");

  await page.evaluate(
    async (fixtures) => {
      const { useConversationStore, DEFAULT_TITLE } =
        await import("/src/store/conversation.ts");
      const { useSettingsStore } = await import("/src/store/settings/index.ts");
      useSettingsStore.setState((state) => ({
        system: { ...state.system, language: "en", theme: "light" },
        ai: {
          ...state.ai,
          apiType: "openai-compatible",
          apiBaseUrl: globalThis.location.origin + "/stage05-mock/v1",
          apiKey: "fixture-only",
          model: "fixture-model",
        },
      }));
      for (const [title, files] of fixtures) {
        const state = useConversationStore.getState();
        const id =
          Object.values(state.conversations).find(
            (item) => item.title === DEFAULT_TITLE,
          )?.id ?? state.createConversation();
        state.switchConversation(id);
        state.renameConversation(id, title);
        const result = state.replaceProject({
          files,
          activeFile: "index.html",
        });
        if (!result.ok) throw Error(result.error);
      }
    },
    [
      ["Trail calculator", calculator],
      ["Subscriptions", await singleFile("subscriptions")],
      ["Daily habits", await singleFile("habits")],
    ],
  );

  if (before) {
    await button("Sessions").click();
    await expect(
      page.getByText("Trail calculator", { exact: true }),
    ).toBeVisible();
    await capture("02-session-list");
    await page.keyboard.press("Escape");
  } else {
    await expect(getCard("Trail calculator")).toBeVisible();
    await capture("02-library");
    await getCard("Daily habits").getByRole("button", { name: "Edit" }).click();
  }
  const habitsReady = () =>
    expect(frame.getByRole("button", { name: "Add habit" })).toBeEnabled();
  await habitsReady();
  await capture("03-editor-preview");
  await button("Code").click();
  await expect(page.locator(".cm-editor")).toBeVisible();
  await capture("04-editor-code");
  await button("Preview").click();
  await habitsReady();

  let release;
  const paused = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/stage05-mock/v1/chat/completions", async (route) => {
    await paused;
    await route.abort().catch(() => {});
  });
  await page
    .getByPlaceholder(
      before ? "Describe the app you want..." : "Describe a change…",
    )
    .fill("Add a simple weekly review.");
  await button("Send").click();
  await expect(button("Stop")).toBeVisible();
  await expect(
    page.getByText("Add a simple weekly review.", { exact: true }),
  ).toBeVisible();
  if (!before)
    await expect(
      page.getByText("Preparing your request…", { exact: true }),
    ).toBeVisible();
  await capture("05-generating");
  await button("Stop").click();
  release();
  await setAppearance("dark", "en");
  await capture("07-editor-dark");

  if (!before) {
    await button("Code").click();
    await expect(page.locator(".cm-editor")).toBeVisible();
    await capture("11-code-dark");
    await button("Preview").click();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("mobile-layout")).toBeVisible();
  if (!before) {
    await capture("08-mobile-chat");
    await button("App workspace").click();
  }
  await habitsReady();
  await capture(before ? "08-mobile-editor" : "08-mobile-preview");
  await page.setViewportSize({ width: 768, height: 1024 });
  await habitsReady();
  await capture("09-tablet-editor");
  await page.setViewportSize({ width: 1280, height: 800 });
  await habitsReady();
  await capture("10-editor-1280");

  if (!before) {
    await setAppearance("light", "en");
    await button("Run app").click();
    await habitsReady();
    await frame.getByLabel("Habit name").fill("Read 12 pages");
    await frame.getByRole("button", { name: "Add habit" }).click();
    await expect(
      frame.getByText("Read 12 pages", { exact: false }),
    ).toBeVisible();
    await capture("12-app-player");
    await page.getByText("App data", { exact: true }).click();
    await button("Show usage").click();
    await expect(page.getByText(/1 keys .* bytes/)).toBeVisible();
    await capture("13-app-data");
    await button("Back to my apps").click();
    await setAppearance("dark", "ru");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByRole("heading", { name: "Что создадим?" }),
    ).toBeVisible();
    await capture("14-mobile-home-ru");
    await button("Настройки").click();
    await page.getByRole("tab", { name: "Оформление" }).click();
    await capture("15-mobile-settings-ru");
  }
} finally {
  await browser.close();
}
