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

`pnpm dev` and `pnpm preview` start the local SQLite Storage API for projects that use slapps sdk 0.1.0. The pinned browser library ships with Builder. Test profiles are under **App data → Diagnostics**. SQLite uses `.slapps-data/storage.sqlite` by default. [Storage](docs/STORAGE.md) · [SDK integration](docs/SDK_INTEGRATION.md)

## Create, edit and run an app

1. On the home screen, set up an **AI model**, describe your idea, and choose **Create app**. Add images or supported files, try a prompt suggestion, import a ZIP or folder, or choose **Start with code**.
2. In the editor, use **Preview** to check the app and **Code** to edit the same sources in CodeMirror. The project bar opens history, exports source ZIPs, and launches the app. Mobile layouts switch between chat and the app workspace.
3. In **My apps**, run, edit, rename, duplicate, export, or delete an app. **Run app** opens it inside Builder's sandbox. **App data** shows storage usage and offers separate JSON export and confirmed deletion.

OpenAI, Anthropic, Google Gemini, and OpenAI-compatible endpoints use the existing browser provider settings. For LM Studio use OpenAI Compatible with the configured server URL, model identifier, and credentials accepted by that server. Appearance settings offer English, Simplified Chinese and Russian, along with light, dark and system themes. [User workflows](docs/UX.md)

User projects use HTML, CSS, vanilla JavaScript, JSON, and local assets. Saved projects that require a build are available for source inspection and ZIP export. [Architecture](docs/ARCHITECTURE.md)

## Checks and license

The file agent limits model requests, tools, time, retries and repairs across each task. Static Runtime checks the final snapshot for missing local files, invalid managed dependencies and classic script syntax errors. Preview messages from project JavaScript appear in the diagnostic log. ZIP exports include the exact versions of referenced managed scripts and their license notices. [Managed libraries and examples](docs/LIBRARIES.md) · [Stage 3 benchmark](docs/reports/stage-03/BENCHMARK_PROMPTS.md)

Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:e2e`. Install the test browser with `pnpm exec playwright install chromium`, or set `PLAYWRIGHT_CHANNEL=msedge` when Microsoft Edge is already installed. For artifact checks run `pnpm build` and `pnpm build:check`.

The managed-storage proof of concept and its fixture and model checks are recorded in the [Stage 4 report](docs/reports/stage-04/SUMMARY.md).

The fork preserves the original GPLv3 license and Open Builder copyright. GitHub Actions remain disabled. Distribution of built artifacts awaits a separate review. [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Security](SECURITY.md) · [Stage 2](docs/reports/stage-02/SUMMARY.md)

[Stage 5 UX and validation](docs/reports/stage-05/SUMMARY.md)
