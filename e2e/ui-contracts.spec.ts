import { openActiveProject, waitForAppReady } from "./helpers/app-ready";
import { expect, test, type Locator, type Page } from "@playwright/test";

const baseFiles = {
  "index.html": `<!doctype html><html><body><main data-ob-id="app"><h1>Dialog fixture</h1></main></body></html>`,
  "src/app.js": 'export const fixture = "Starter";',
};

async function seedProject(page: Page) {
  await page.goto("/");
  await waitForAppReady(page);
  await page.evaluate(async (files) => {
    const conversationUrl = "/src/store/conversation.ts";
    const settingsUrl = "/src/store/settings/index.ts";
    const snapshotsUrl = "/src/store/snapshot.ts";
    const { useConversationStore } = await import(conversationUrl);
    const { useSettingsStore } = await import(settingsUrl);
    const { useSnapshotStore } = await import(snapshotsUrl);
    useSettingsStore.setState((state: { system: Record<string, unknown> }) => ({
      system: { ...state.system, language: "en" },
    }));
    const state = useConversationStore.getState();
    const id = state.activeId ?? state.createConversation();
    state.switchConversation(id);
    const replaced = state.replaceProject({
      files,
      activeFile: "src/app.js",
    });
    if (!replaced.ok) throw new Error(replaced.error);
    for (let index = 0; index < 16; index += 1) {
      useSnapshotStore.getState().createSnapshot(id, `snapshot-${index}`, {
        ...files,
        "src/app.js": `export const version = ${index};`,
      });
    }
  }, baseFiles);
  await openActiveProject(page);
}

async function expectSingleScrollableBody(
  dialog: Locator,
  options: { footer?: boolean } = {},
) {
  await dialog.evaluate(
    () => new Promise<void>((resolve) => window.setTimeout(resolve, 250)),
  );
  const bodies = dialog.locator('[data-slot="dialog-body"]');
  await expect(bodies).toHaveCount(1);
  const body = bodies.first();
  await expect
    .poll(() =>
      body.evaluate(
        (node) =>
          node.scrollHeight > node.clientHeight &&
          getComputedStyle(node).overflowY === "auto",
      ),
    )
    .toBe(true);

  const header = dialog.locator('[data-slot="dialog-header"]');
  const headerBefore = await header.boundingBox();
  const footer = options.footer
    ? dialog.locator('[data-slot="dialog-footer"]')
    : null;
  const footerBefore = footer ? await footer.boundingBox() : null;
  await body.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect
    .poll(() => body.evaluate((node) => node.scrollTop > 0))
    .toBe(true);
  const headerAfter = await header.boundingBox();
  expect(Math.abs((headerAfter?.y ?? 0) - (headerBefore?.y ?? 0))).toBeLessThan(
    1,
  );
  if (footer) {
    const footerAfter = await footer.boundingBox();
    expect(
      Math.abs((footerAfter?.y ?? 0) - (footerBefore?.y ?? 0)),
    ).toBeLessThan(1);
  }
}

async function closeDialog(dialog: Locator) {
  await dialog.locator('[data-slot="dialog-close"]').click();
  await expect(dialog).toHaveCount(0);
}

test("keeps history and import dialogs usable in a short desktop viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 320 });
  await seedProject(page);

  await page.getByRole("button", { name: "Open snapshot history" }).click();
  let dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Snapshot History" }),
  ).toBeVisible();
  await expectSingleScrollableBody(dialog);
  await closeDialog(dialog);

  await page.setViewportSize({ width: 980, height: 240 });
  await page.getByRole("button", { name: "Add attachment" }).click();
  await page.getByRole("menuitem", { name: "Upload project" }).click();
  dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Import project" }),
  ).toBeVisible();
  await expectSingleScrollableBody(dialog, { footer: true });
  await closeDialog(dialog);
});
