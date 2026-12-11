import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { localPorts } from "./scripts/local-ports.mjs";
import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

const { builderPort, runtimePort } = localPorts();
const server = {
  host: "localhost",
  port: builderPort,
  strictPort: true,
  headers: {
    "Content-Security-Policy":
      "frame-src http://127.0.0.1:" + runtimePort + "; object-src 'none'",
  },
};

const runtimeConfig: Plugin = {
  name: "static-runtime-config",
  configureServer: connectRuntimeConfig,
  configurePreviewServer: connectRuntimeConfig,
};

function connectRuntimeConfig({
  middlewares,
}: Pick<import("vite").ViteDevServer, "middlewares">) {
  middlewares.use("/runtime-config.json", (_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Cache-Control", "no-store");
    response.end(JSON.stringify({ port: runtimePort }));
  });
}

export default defineConfig({
  plugins: [react(), tailwindcss(), runtimeConfig],
  server: {
    ...server,
    fs: {
      deny: [
        "**/.env",
        "**/.env.*",
        "**/*.{crt,pem}",
        "**/.git/**",
        "**/.slapps-data/**",
        "**/*.sqlite",
        "**/*.sqlite-*",
      ],
    },
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  preview: server,
  build: {
    rolldownOptions: {
      output: {
        // Required while recursive dependency capture is disabled below;
        // otherwise lazy Markdown chunks can form invalid cycles.
        strictExecutionOrder: true,
        codeSplitting: {
          minSize: 20_000,
          maxSize: 480_000,
          includeDependenciesRecursively: false,
          groups: [
            {
              name: "chat-input",
              test: /src[\\/]components[\\/]chat[\\/](?:ChatInput\.tsx|chat-input[\\/])/,
              minSize: 5_000,
              priority: 10,
            },
            {
              name: "vendor-editor",
              test: /node_modules[\\/](?:@codemirror|@lezer|codemirror)/,
              priority: 30,
            },
            {
              name: "vendor-ai-openai",
              test: /node_modules[\\/]@ai-sdk[\\/]openai/,
              priority: 25,
            },
            {
              name: "vendor-ai-anthropic",
              test: /node_modules[\\/]@ai-sdk[\\/]anthropic/,
              priority: 25,
            },
            {
              name: "vendor-ai-google",
              test: /node_modules[\\/]@ai-sdk[\\/]google/,
              priority: 25,
            },
            {
              name: "vendor-ai-compatible",
              test: /node_modules[\\/]@ai-sdk[\\/]openai-compatible/,
              priority: 25,
            },
            {
              name: "vendor-ai-core",
              test: /node_modules[\\/](?:ai|@ai-sdk[\\/])/,
              priority: 20,
            },
            {
              name: "vendor-markdown",
              test: /node_modules[\\/](?:react-markdown|remark-|rehype-|highlight\.js|micromark|unified|mdast|hast|unist|vfile)/,
              priority: 20,
            },
            {
              name: "vendor-react",
              test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-radix",
              test: /node_modules[\\/](?:radix-ui|@radix-ui)/,
              priority: 15,
            },
            {
              name: "vendor-icons",
              test: /node_modules[\\/]lucide-react/,
              priority: 15,
            },
            {
              name: "vendor-shared",
              test: /node_modules/,
              minShareCount: 2,
              minSize: 30_000,
              maxSize: 480_000,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
    execArgv: ["--no-experimental-webstorage"],
    exclude: [...configDefaults.exclude, "e2e/**", "scripts/**/*.test.mjs"],
  },
});
