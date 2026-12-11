# slapps builder

slapps builder is an open-source AI builder for static personal web apps and browser games. It is based on [Open Builder v2.0.0](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c). [Русский](README.ru.md) · [中文](README.zh-CN.md)

## Run locally

Use Node.js 24 or 25 and pnpm 11.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open [the Builder](http://localhost:53193). The command starts the Builder and the HTTP Runtime on separate loopback origins. Press Ctrl+C to stop both. Set `SLAPPS_BUILDER_PORT` and `SLAPPS_RUNTIME_PORT` to use other ports. The defaults are 53193 and 53194. The Builder's origin determines which browser storage is available.

Use `pnpm build` and `pnpm preview` to check the production Builder locally. Build output goes to `dist/`. The preview command starts its own Runtime and uses the same port settings.

`pnpm dev` and `pnpm preview` start the local SQLite Storage API for projects that use slapps sdk 0.1.0. The pinned browser library ships with Builder. Choose Test User A or B in preview to verify storage isolation. SQLite uses `.slapps-data/storage.sqlite` by default. [Storage](docs/STORAGE.md) · [SDK integration](docs/SDK_INTEGRATION.md)

## Work with projects

Each new project starts with `index.html`, `style.css`, and `script.js`. Create or edit files in CodeMirror, preview in desktop, tablet, or mobile widths, and use the conversation history to restore a version. The attachment menu accepts project ZIPs and folders. In Code, **Download source** exports sources and local assets. A saved project that requires a framework opens for inspection and source export.

User apps run as HTML, CSS, vanilla JavaScript, and JSON with local assets. The Builder uses React, TypeScript and Vite. Its trusted UI can connect to OpenAI, Anthropic, Google Gemini, and OpenAI-compatible endpoints. For LM Studio use OpenAI Compatible, the configured server URL and model identifier, and the server's API key or a nonempty placeholder for a server that accepts one. Enable browser CORS on the model endpoint if required by that server.

## Checks and license

The file agent limits model requests, tools, time, retries and repairs across each task. Static Runtime checks the final snapshot for missing local files, invalid managed dependencies and classic script syntax errors. Preview messages from project JavaScript appear in the diagnostic log. ZIP exports include the exact versions of referenced managed scripts and their license notices. [Managed libraries and examples](docs/LIBRARIES.md) · [Stage 3 benchmark](docs/reports/stage-03/BENCHMARK_PROMPTS.md)

Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:e2e`. Install the test browser with `pnpm exec playwright install chromium`, or set `PLAYWRIGHT_CHANNEL=msedge` when Microsoft Edge is already installed. For dependency and artifact checks use `pnpm build --sourcemap` and `pnpm build:check dist --sourcemaps`.

The managed-storage proof of concept and its fixture and model checks are recorded in the [Stage 4 report](docs/reports/stage-04/SUMMARY.md).

The fork preserves the original GPLv3 license and Open Builder copyright. GitHub Actions remain disabled. Distribution of built artifacts awaits a separate review. [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Security](SECURITY.md) · [Stage 2](docs/reports/stage-02/SUMMARY.md)
