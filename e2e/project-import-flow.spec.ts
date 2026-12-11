import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { openActiveProject, waitForAppReady } from "./helpers/app-ready";

async function openImport(
  page: import("@playwright/test").Page,
): Promise<void> {
  await page
    .getByRole("button", { name: "Add attachment", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Upload project", exact: true })
    .click();
}

test("imports a locally checked ZIP into a new conversation and downloads its original source", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto("/");
  await waitForAppReady(page);
  const original = await page.evaluate(async () => {
    const settingsPath = "/src/store/settings/index.ts";
    const { useSettingsStore } = await import(settingsPath);
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
    const storePath = "/src/store/conversation.ts";
    const { useConversationStore: store } = await import(storePath);
    store.getState().createConversation();
    store.getState().replaceProject({
      files: { "index.html": "<h1>Original project</h1>" },
    });
    store
      .getState()
      .setMessages([
        { role: "user", content: "Original conversation history" },
      ]);
    const id = store.getState().activeId!;
    return {
      id,
      conversation: JSON.stringify(store.getState().conversations[id]),
    };
  });
  const gif = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64",
  );
  const zip = new JSZip();
  zip.file(
    "demo/index.html",
    '<!doctype html><html><body><h1>Imported site</h1><img src="./public/pixel.gif" alt="Pixel"></body></html>',
  );
  zip.file("demo/public/pixel.gif", gif);
  await openActiveProject(page);
  await openImport(page);
  await page.locator('input[accept*="application/zip"]').setInputFiles({
    name: "demo.zip",
    mimeType: "application/zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  });
  const importButton = page.getByRole("button", {
    name: "Import project",
    exact: true,
  });
  await expect(importButton).toBeEnabled();
  await expect(
    page.getByText("Checked and ready to import", { exact: true }),
  ).toBeVisible();
  await importButton.click();
  await expect(
    page.getByRole("dialog", { name: "Import project" }),
  ).toHaveCount(0);
  await expect(
    page
      .frameLocator('iframe[title="Static preview"]')
      .getByRole("heading", { name: "Imported site" }),
  ).toBeVisible();
  const state = await page.evaluate(async (id) => {
    const storePath = "/src/store/conversation.ts";
    const { useConversationStore: store } = await import(storePath);
    const state = store.getState();
    return {
      id: state.activeId,
      original: JSON.stringify(state.conversations[id]),
      current: state.conversations[state.activeId!],
    };
  }, original.id);
  expect(state.id).not.toBe(original.id);
  expect(state.original).toBe(original.conversation);
  expect(state.current.assets["public/pixel.gif"].mimeType).toBe("image/gif");
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: undefined,
    });
  });
  await page.getByRole("button", { name: "Code", exact: true }).last().click();
  await page
    .getByRole("button", { name: "Download project", exact: true })
    .click();
  const downloaded = page.waitForEvent("download");
  await page
    .getByRole("menuitem", { name: "Download source", exact: true })
    .click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("project.zip");
  const archive = await JSZip.loadAsync(
    await readFile((await download.path())!),
  );
  expect(await archive.file("index.html")!.async("string")).toContain(
    "Imported site",
  );
  expect(await archive.file("public/pixel.gif")!.async("nodebuffer")).toEqual(
    gif,
  );
});
