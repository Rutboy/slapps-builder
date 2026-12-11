import { defineConfig, devices } from "@playwright/test";
import { localPorts } from "./scripts/local-ports.mjs";

const { builderPort } = localPorts();
const baseURL = "http://localhost:" + builderPort;
const edge = process.env.PLAYWRIGHT_CHANNEL === "msedge";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    channel: edge ? "msedge" : undefined,
    baseURL,
    locale: "en-US",
    serviceWorkers: "block",
    launchOptions: { args: ["--disable-background-networking"] },
  },
  webServer: { command: "node scripts/serve.mjs", url: baseURL },
});
