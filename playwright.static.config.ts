import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "static-profile.spec.ts",
  workers: 1,
  use: {
    ...devices["Desktop Edge"],
    channel: "msedge",
    baseURL: "http://localhost:53193",
    serviceWorkers: "block",
    launchOptions: { args: ["--disable-background-networking"] },
  },
  webServer: [
    { command: "node scripts/static-runtime.mjs", port: 53194 },
    {
      command: "node node_modules/vite/bin/vite.js --mode static",
      url: "http://localhost:53193",
    },
  ],
});
