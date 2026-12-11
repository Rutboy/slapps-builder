import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import JSZip from "jszip";

const expect = playwrightExpect.configure({ timeout: 3500 });

const common =
  "Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible.";
const calculator =
  "Build a unit economics calculator. Label numeric inputs 'Revenue per unit', 'Cost per unit', 'Units', and 'Fixed costs'. Use a 'Calculate' button. Display computed net profit = (revenue per unit - cost per unit) × units - fixed costs in a visible element with data-testid=\"net-profit\". Reject negative inputs with a role=alert validation message. Zero is valid. Include a native or local chart visualization.";

async function fillCalculator(frame, cost = "4") {
  for (const [label, value] of [
    ["Revenue per unit", "10"],
    ["Cost per unit", cost],
    ["Units", "5"],
    ["Fixed costs", "2"],
  ])
    await frame.getByLabel(label, { exact: true }).fill(value);
  await frame.getByRole("button", { name: "Calculate", exact: true }).click();
}

async function checkCalculator(frame) {
  await fillCalculator(frame);
  await expect(frame.getByTestId("net-profit")).toContainText("28");
  await frame.getByLabel("Units", { exact: true }).fill("0");
  await frame.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(frame.getByTestId("net-profit")).toContainText(/[-−]\s*\$?2/);
  await fillCalculator(frame, "-1");
  await expect(frame.getByRole("alert")).toBeVisible();
}

export const benchmarkCases = [
  {
    id: "calculator",
    prompts: [common + " " + calculator],
    check: checkCalculator,
  },
  {
    id: "english",
    prompts: [
      common +
        " Build an English trainer. Start in flashcards with 'Reveal' and 'Next card' buttons. Add 'Quiz' and 'Flashcards' mode buttons. The first quiz question asks for the English translation of 'кошка', with a 'Cat' answer button. Put the correct answer count in a visible element with data-testid=\"correct-count\". Include session statistics.",
    ],
    check: async (frame) => {
      await frame.getByRole("button", { name: "Reveal", exact: true }).click();
      await frame
        .getByRole("button", { name: "Next card", exact: true })
        .click();
      await frame.getByRole("button", { name: "Quiz", exact: true }).click();
      await frame.getByRole("button", { name: "Cat", exact: true }).click();
      await expect(frame.getByTestId("correct-count")).toContainText("1");
      await frame
        .getByRole("button", { name: "Flashcards", exact: true })
        .click();
      await expect(
        frame.getByRole("button", { name: "Reveal", exact: true }),
      ).toBeVisible();
    },
  },
  {
    id: "kanban",
    prompts: [
      common +
        " Build a Kanban board with 'To do', 'Doing', 'Done' regions, card creation, editing, movement and deletion. Label the card input 'Card title' and creation button 'Add card'. On each card provide buttons 'Edit', 'Move to Doing' from To do, and 'Delete', plus a 'Save card' button during edit. Keep the four flows usable with a keyboard. Use permitted local SortableJS only if it helps.",
    ],
    check: async (frame) => {
      const field = frame.getByLabel("Card title", { exact: true });
      await field.fill("Synthetic card");
      await frame
        .getByRole("button", { name: "Add card", exact: true })
        .click();
      await frame.getByRole("button", { name: "Edit", exact: true }).click();
      const cardField = frame
        .getByRole("region", { name: "To do", exact: true })
        .getByLabel("Card title", { exact: true });
      await ((await cardField.count()) ? cardField : field).fill(
        "Updated synthetic card",
      );
      await frame
        .getByRole("button", { name: "Save card", exact: true })
        .click();
      await frame
        .getByRole("button", { name: "Move to Doing", exact: true })
        .click();
      const target = frame.getByRole("region", { name: "Doing", exact: true });
      await expect(target.getByText("Updated synthetic card")).toBeVisible();
      await target.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(frame.getByText("Updated synthetic card")).toHaveCount(0);
    },
  },
  {
    id: "csv",
    prompts: [
      common +
        " Build a CSV analyzer. Label the file input 'CSV file' and the filter 'Filter rows'. For CSV with columns name,amount show a table, filter it by name and display the sum of visible amounts in data-testid=\"amount-total\". Use Papa Parse when available in the local registry. Never upload the file. Handle empty and invalid inputs.",
    ],
    check: async (frame) => {
      await frame.getByLabel("CSV file", { exact: true }).setInputFiles({
        name: "synthetic.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("name,amount\nAster,12\nBirch,7\n"),
      });
      await expect(
        frame.getByRole("row").filter({ hasText: "Aster" }),
      ).toBeVisible();
      await expect(frame.getByTestId("amount-total")).toContainText("19");
      await frame.getByLabel("Filter rows", { exact: true }).fill("Birch");
      await expect(
        frame.getByRole("row").filter({ hasText: "Aster" }),
      ).toHaveCount(0);
      await expect(frame.getByTestId("amount-total")).toContainText("7");
    },
  },
  {
    id: "game",
    prompts: [
      common +
        " Build an original simple Canvas game where a player dodges obstacles falling down a 2D screen. Include a loop, keyboard arrows and 'Left' and 'Right' on-screen buttons, collisions, and a visible score with data-testid=\"score\". Use 'Start game' and 'Play again' buttons and show the text 'Game over' on collision. With no movement, ensure the first obstacle collides with the starting position within 8 seconds so the game-over and restart can be exercised deterministically.",
    ],
    check: async (frame) => {
      await frame
        .getByRole("button", { name: "Start game", exact: true })
        .click();
      await expect(frame.locator("canvas")).toBeVisible();
      await expect(frame.getByTestId("score")).toBeVisible();
      for (const name of ["Left", "Right"]) {
        await expect(
          frame.getByRole("button", { name, exact: true }),
        ).toBeVisible();
      }
      await expect(frame.getByText("Game over", { exact: true })).toBeVisible({
        timeout: 8500,
      });
      await frame
        .getByRole("button", { name: "Play again", exact: true })
        .click();
      await expect(frame.getByText("Game over", { exact: true })).toBeHidden();
    },
  },
  {
    id: "sequence",
    prompts: [
      common + " " + calculator + " Keep CSS in style.css.",
      "Add a keyboard-operable button labeled 'Dark theme' that toggles dark mode with aria-pressed. Preserve calculator behavior.",
      "Add a 'Reset' button that clears calculator inputs and results. Preserve calculator behavior and dark mode.",
      "Change only the HTML heading to 'Updated unit economics'. Keep every CSS file byte-for-byte unchanged and preserve the calculator, theme and reset.",
    ],
    check: async (frame, index) => {
      await checkCalculator(frame);
      if (index >= 1) {
        const theme = frame.getByRole("button", {
          name: "Dark theme",
          exact: true,
        });
        await theme.press("Enter");
        await expect(theme).toHaveAttribute("aria-pressed", "true");
      }
      if (index >= 2) {
        await frame.getByRole("button", { name: "Reset", exact: true }).click();
        await expect(frame.getByLabel("Units", { exact: true })).toHaveValue(
          "",
        );
      }
      if (index === 3) {
        await expect(
          frame.getByRole("heading", {
            name: "Updated unit economics",
            exact: true,
          }),
        ).toBeVisible();
      }
    },
  },
];

export async function openBenchmarkBrowser(root, fetch, output) {
  function listen(server, host) {
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, host, () =>
        resolve("http://" + host + ":" + server.address().port),
      );
    });
  }
  const builder = createServer((request, response) => {
    const snapshot = new URL(request.url, "http://localhost").searchParams.get(
      "snapshot",
    );
    response.setHeader("Content-Type", "text/html;charset=utf-8");
    if (!/^[\da-f-]{36}$/.test(snapshot ?? ""))
      return response.end("<!doctype html>");
    response.end(
      `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}iframe{display:block;width:100%;height:100vh;border:0}</style><iframe title="Static preview" sandbox="allow-scripts" src="${runtimeOrigin}/snapshots/${snapshot}/index.html"></iframe>`,
    );
  });
  let runtime;
  let browser;
  let runtimeOrigin;
  async function close() {
    await browser?.close();
    runtime?.close();
    builder.close();
  }
  try {
    const builderOrigin = await listen(builder, "localhost");
    const source = pathToFileURL(
      resolve(root, "scripts/static-runtime.mjs"),
    ).href;
    const { createStaticRuntime } = await import(source);
    runtime = createStaticRuntime(builderOrigin);
    runtimeOrigin = await listen(runtime, "127.0.0.1");
    browser = await chromium.launch({
      channel: "msedge",
      args: ["--disable-background-networking"],
    });
    const viewer = randomUUID();
    const publish = (files, verify) =>
      fetch(runtimeOrigin + "/snapshots", {
        method: "POST",
        headers: { Origin: builderOrigin, "Content-Type": "application/json" },
        body: JSON.stringify({ viewer, files, verify }),
      });
    return {
      version: browser.version(),
      close,
      async verify(files, signal) {
        signal.throwIfAborted();
        const response = await publish(files, true);
        if (!response.ok && response.status !== 422) return null;
        signal.throwIfAborted();
        return (await response.json()).findings ?? null;
      },
      async checkArchive(blob, check, index) {
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const suffixTypes = {
          html: "text/html; charset=utf-8",
          css: "text/css",
          js: "text/javascript",
          mjs: "text/javascript",
          svg: "image/svg+xml",
          json: "application/json",
        };
        const server = createServer(async (request, response) => {
          try {
            const pathname = new URL(request.url, "http://localhost").pathname;
            const path = decodeURIComponent(pathname.slice(1)) || "index.html";
            const entry = zip.file(path);
            if (!entry || !["GET", "HEAD"].includes(request.method)) {
              response.statusCode = 404;
              response.end();
              return;
            }
            response.setHeader(
              "Content-Type",
              suffixTypes[path.split(".").at(-1)] ?? "application/octet-stream",
            );
            response.end(await entry.async("nodebuffer"));
          } catch {
            response.statusCode = 400;
            response.end();
          }
        });
        const archiveOrigin = await listen(server, "127.0.0.1");
        const page = await browser.newPage({
          viewport: { width: 1280, height: 900 },
        });
        page.setDefaultTimeout(3500);
        const checks = { functional: false, externalRequests: 0 };
        await page.route("**/*", (route) => {
          if (new URL(route.request().url()).origin === archiveOrigin)
            return route.continue();
          checks.externalRequests++;
          return route.abort();
        });
        try {
          await page.goto(archiveOrigin);
          await check(page, index);
          checks.functional = true;
        } catch (error) {
          checks.failedCheck = stripVTControlCharacters(error.message).split(
            "\n",
          )[0];
        } finally {
          await page.close();
          await new Promise((resolve) => server.close(resolve));
        }
        return checks;
      },
      async check(name, files, check, index, before) {
        const result = {
          functional: false,
          browserErrors: 0,
          externalRequests: 0,
          browserErrorSamples: [],
        };
        const response = await publish(files, false);
        result.snapshotStatus = response.status;
        if (!response.ok) return result;
        const { id } = await response.json();
        for (const [size, viewport] of [
          ["desktop", { width: 1280, height: 900 }],
          ["mobile", { width: 390, height: 844 }],
        ]) {
          const page = await browser.newPage({ viewport });
          page.setDefaultTimeout(3500);
          await page.route("**/*", (route) => {
            const origin = new URL(route.request().url()).origin;
            if (origin === builderOrigin || origin === runtimeOrigin)
              return route.continue();
            result.externalRequests++;
            return route.abort();
          });
          page.on("pageerror", (error) => {
            result.browserErrors++;
            if (result.browserErrorSamples.length < 3)
              result.browserErrorSamples.push(error.message.slice(0, 120));
          });
          try {
            await page.goto(builderOrigin + "/?snapshot=" + id);
            await page.screenshot({
              path: resolve(output, name + "-" + size + ".png"),
            });
            const iframe = page.frames()[1];
            if (size === "mobile" && iframe) {
              result.mobileFits = await iframe
                .locator("html")
                .evaluate((html) => html.scrollWidth <= html.clientWidth);
            }
            if (size === "desktop") {
              try {
                await check(page.frameLocator("iframe"), index);
                result.functional = true;
              } catch (error) {
                result.failedCheck = stripVTControlCharacters(error.message)
                  .split("\n")
                  .filter(Boolean)[0]
                  .slice(0, 200);
                result.assertion = stripVTControlCharacters(error.message)
                  .split("\n")
                  .filter(Boolean)
                  .slice(1, 8)
                  .join(" ")
                  .slice(0, 350);
              }
            }
          } finally {
            await page.close();
          }
        }
        if (index === 3)
          result.manualCssPreserved =
            files["style.css"] === before["style.css"];
        return result;
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
