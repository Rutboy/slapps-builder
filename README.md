# slapps builder

**Experimental / Pre-alpha** · [Русский](README.ru.md) · [简体中文](README.zh-CN.md)

slapps builder is an open-source AI builder for small personal web apps and browser games. Use the local static profile to create, edit, preview, and export an app you control.

The public [slapps-builder fork](https://github.com/Rutboy/slapps-builder) is the canonical codebase. Its default branch is `slapps-builder`.

Based on [Open Builder](https://github.com/Amery2010/open-builder), v2.0.0 at [`174bcf7`](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c). The static profile adds a direct CodeMirror editor and a loopback HTTP runtime for browser-native apps, while reusing Open Builder's project files, snapshots, ZIP handling, and file agent. The inherited standard profile is included for development and compatibility.

## What you can build

- Start from an HTML, CSS, and vanilla JavaScript template, or import a ZIP or folder containing a root `index.html`. Use relative paths for local pages, scripts, CSS, JSON, and assets.
- Edit files in **Code**, run them in **Preview**, and use **Reload preview** to restart the current app. Sessions and project snapshots are stored in the browser. Snapshot history supports rollback.
- Use **Code → Download project → Download source** to export a source ZIP. Editing, preview, import, and export work without a model. A configured model can read and edit allowed project files via the file agent.
- The static profile supports client-side computation and local files. It excludes user-side servers, npm packages, build pipelines, external resources, and application network requests.

## Run locally from source

Requirements for the verified Windows setup are Git, Node.js 24 and pnpm 11. If needed, install pnpm with `npm install --global pnpm@11` (`npm.cmd` works in PowerShell where script execution is restricted).

```powershell
git clone --config core.autocrlf=false https://github.com/Rutboy/slapps-builder.git
cd slapps-builder
pnpm install --frozen-lockfile
pnpm runtime:static
```

In a second terminal in the same folder, run `pnpm dev:static`. Open [http://localhost:53193](http://localhost:53193). The runtime binds to `127.0.0.1:53194` and accepts snapshots from the configured Builder origin. For a local production build, run `pnpm build:static` and then `pnpm preview:static` in place of the dev server. Keep the runtime running.

## Configure a model

Open **Settings → Model**. Choose **OpenAI**, **Anthropic**, **Google**, or **OpenAI Compatible**. Enter the provider's API base URL, a model ID available to your account, and its API key. Model requests use your provider account and may incur charges. Use an endpoint that allows browser requests from the Builder origin, and keep the key in local settings.

For a local model, run an OpenAI-compatible server with a tool-capable model. Select **OpenAI Compatible**, enter the local base URL and exact served model ID. For example, Ollama exposes its compatible API at `http://localhost:11434/v1`. Allow `http://localhost:53193` in the server's CORS settings if needed. If the server ignores authentication and the form requires a value, enter a non-secret placeholder. Local endpoints must support streaming tool calls for the file agent. This stage verified the agent with a mock SSE provider. The static profile uses the API adapter. The inherited native Local CLI is documented in the [Open Builder guide](docs/user-guide.md). [Ollama OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility)

## Security and licensing

Run the static runtime on a trusted local machine with synthetic data. The iframe sandbox and CSP restrict preview capabilities. They provide no production isolation guarantee against malicious apps or resource exhaustion. The loopback service has no multi-user authentication, and browser provider keys are accessible to the trusted UI. Projects and settings are scoped to the browser origin. Export sources before changing origin or clearing site data. [Security policy](SECURITY.md) · [Threat model](docs/SECURITY.md)

Open Builder, Inc. retains its original copyright. slapps builder's first-party source is licensed under GPLv3. Dependencies retain their own licenses. The current build includes Nodebox code under the Sustainable Use License. Public distribution of the current application builds is on hold. [GPLv3](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

## Roadmap and contributing

Validate the agent against a local model, separate restricted dependencies from the static distribution, and further test preview isolation and resource limits. The future commercial slapps platform and the independent slapps sdk are separate products. [Roadmap](docs/ROADMAP.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing and checks](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)
