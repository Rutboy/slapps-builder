# Third-party notices

## Open Builder

slapps builder derives from Open Builder v2.0.0 (commit 174bcf7341a65101f7cdc97ff6fd386dd50ade4c). Copyright © 2026 Open Builder, Inc. The original GPLv3 license and copyright notice are retained. [Source](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c) · [License](LICENSE)

## Current dependency review

The Stage 2 review used the resolved manifests in a fresh frozen install, the lockfile and the source maps. Exact package versions and integrity records are in [pnpm-lock.yaml](pnpm-lock.yaml).

| Declared license        | Direct packages                                                                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Apache-2.0              | AI SDK and its OpenAI, OpenAI-compatible, Anthropic and Google adapters, class-variance-authority, localforage, Playwright, TypeScript                                                                                                                                         |
| BSD-3-Clause            | diff, highlight.js                                                                                                                                                                                                                                                             |
| ISC                     | lucide-react                                                                                                                                                                                                                                                                   |
| MIT or GPL-3.0-or-later | JSZip                                                                                                                                                                                                                                                                          |
| MIT                     | CodeMirror, React, React DOM, TanStack Virtual, browser-image-compression, clsx, file-saver, material-icon-theme, Radix UI, React Markdown, React Resizable Panels, rehype-highlight, rehype-sanitize, remark-gfm, Zod, Zustand, and the remaining direct development packages |

Significant resolved transitive packages include the AI SDK provider utilities (Apache-2.0), Lezer, Scheduler, Radix primitives, micromark, lowlight, Rolldown and Tailwind Oxide (MIT), pako 1.0.11 (MIT and Zlib), and axe-core 4.13.0 (MPL-2.0, used by accessibility tests). Copied UI components remain part of the Open Builder-derived source. Retain the applicable package copyright, license texts, and NOTICE files when preparing an artifact.

Sandpack React, Sandpack Client and Nodebox were dependencies in earlier revisions. Their license and provenance findings remain in the [historical dependency report](docs/reports/stage-01/DEPENDENCIES.md). The current dependency and artifact verification is recorded in the [Stage 2 results](docs/reports/stage-02/TEST_RESULTS.md).

## Distribution

The managed application library files under `public/vendor/` retain the notices shipped with each pinned package. The Chart.js UMD bundle includes @kurkle/color under MIT. The Lucide browser bundle carries ISC and the MIT notice for Feather-derived icons. ZIP exports carry the notices for the managed scripts they include. [Versions and license files](docs/LIBRARIES.md)

An artifact review remains required for every distribution channel. Verify the bundled packages and assets, collect their notices, and provide GPLv3 Corresponding Source when conveying covered builds. GitHub Actions remain disabled, and distribution approval remains unset. [GPLv3 sections 4–6](https://opensource.org/license/gpl-3.0)

User project ZIPs contain their own source and resources. Verify the terms for any assets bundled with those projects.
