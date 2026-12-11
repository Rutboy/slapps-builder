import { once } from "node:events";
import { createServer } from "node:http";
import { test, expect } from "@playwright/test";
import JSZip from "jszip";
import { libraries, libraryPath } from "../src/lib/library-registry.mjs";

test("keeps Form submission blocked and supports application buttons in the opaque preview", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  const { port } = await (await request.get("/runtime-config.json")).json();
  const runtime = "http://127.0.0.1:" + port;
  const snapshot = await request.post(runtime + "/snapshots", {
    headers: { Origin: baseURL! },
    data: {
      viewer: "10000000-0000-4000-8000-000000000004",
      files: {
        "index.html": `<!doctype html><form>
          <button type="submit">Native submit</button><button type="button">Apply locally</button>
          <output>Initial</output></form>
          <script>
            document.querySelector("form").addEventListener("submit", (event) => {
              event.preventDefault();
              document.querySelector("output").textContent = "Submitted";
            });
            document.querySelector('[type=button]').addEventListener("click", () => {
              document.querySelector("output").textContent = "Applied";
            });
          </script>`,
      },
    },
  });
  expect(snapshot.status()).toBe(201);
  const { id } = await snapshot.json();
  await page.evaluate(
    (url) => {
      const iframe = document.createElement("iframe");
      iframe.title = "Local form test";
      iframe.sandbox.add("allow-scripts");
      iframe.src = url;
      document.body.append(iframe);
    },
    runtime + "/snapshots/" + id + "/index.html",
  );
  const frame = page.frameLocator('iframe[title="Local form test"]');
  await frame.getByRole("button", { name: "Native submit" }).click();
  await expect(frame.locator("output")).toHaveText("Initial");
  await frame.getByRole("button", { name: "Apply locally" }).press("Enter");
  await expect(frame.locator("output")).toHaveText("Applied");
});

test("runs all managed libraries locally in preview and on an independent ZIP host", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  const scriptTags = libraries
    .map(
      (lib) =>
        `<script crossorigin="anonymous" src="./${libraryPath(lib)}"></script>`,
    )
    .join("");
  const files = {
    "index.html": `<!doctype html><meta charset="utf-8">${scriptTags}
      <canvas></canvas><ul><li>One</li><li>Two</li></ul>
      <i data-lucide="check" aria-hidden="true"></i><output></output>
      <script src="./app.js" crossorigin="anonymous"></script>`,
    "app.js": `const chart = new Chart(document.querySelector("canvas"), {
      type: "bar", data: { labels: ["A"], datasets: [{ data: [4] }] },
    });
    const list = Sortable.create(document.querySelector("ul"));
    lucide.createIcons();
    const rows = Papa.parse("name,amount\\nAster,12", { header: true }).data;
    document.querySelector("output").textContent = [
      chart.data.datasets[0].data[0], list.el.children.length,
      Boolean(document.querySelector("svg")),
      rows[0].amount, dayjs("2026-03-01").add(7, "day").format("YYYY-MM-DD"),
    ].join(" / ");`,
  };
  const { port } = await (await request.get("/runtime-config.json")).json();
  const runtime = "http://127.0.0.1:" + port;
  const snapshot = await request.post(runtime + "/snapshots", {
    headers: { Origin: baseURL! },
    data: { viewer: "10000000-0000-4000-8000-000000000003", files },
  });
  expect(snapshot.status()).toBe(201);
  const { id } = await snapshot.json();
  await page.evaluate(
    (url) => {
      const iframe = document.createElement("iframe");
      iframe.title = "managed test";
      iframe.sandbox.add("allow-scripts");
      iframe.src = url;
      document.body.append(iframe);
    },
    runtime + "/snapshots/" + id + "/index.html",
  );
  const expected = "4 / 2 / true / 12 / 2026-03-08";
  await expect(
    page.frameLocator('iframe[title="managed test"]').locator("output"),
  ).toHaveText(expected);

  const encoded = await page.evaluate(async (source) => {
    const archiveModule = "/src/lib/project-assets/archive.ts";
    const { buildProjectZip } = await import(archiveModule);
    const blob = await buildProjectZip(source);
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, files);
  const zip = await JSZip.loadAsync(Uint8Array.from(encoded));
  for (const lib of libraries) {
    expect(zip.file(libraryPath(lib))).not.toBeNull();
    for (const notice of lib.notices)
      expect(zip.file(libraryPath(lib, notice))).not.toBeNull();
  }
  const server = createServer(async (req, res) => {
    const path = req.url === "/" ? "index.html" : (req.url?.slice(1) ?? "");
    const entry = zip.file(path);
    res.statusCode = entry ? 200 : 404;
    if (entry) {
      res.setHeader(
        "Content-Type",
        path.endsWith(".js") ? "text/javascript" : "text/html",
      );
      res.end(await entry.async("nodebuffer"));
    } else res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Static test host did not start.");
    await page.goto("http://127.0.0.1:" + address.port);
    await expect(page.locator("output")).toHaveText(expected);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
