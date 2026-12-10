# Third-party notices

## Open Builder

slapps builder derives from Open Builder v2.0.0 (commit `174bcf7341a65101f7cdc97ff6fd386dd50ade4c`). Copyright © 2026 Open Builder, Inc. The original GPLv3 license and copyright notice are retained. [Source](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c) · [License](LICENSE)

## Preview and build dependencies

| Component and resolved version                       | License and provenance                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sandpack React `2.20.0` and Sandpack Client `2.19.8` | Apache-2.0, Copyright 2022 CodeSandbox BV. Retain the package license and any applicable notices when distributing copies. [License](https://github.com/codesandbox/sandpack/blob/main/LICENSE)                                                                                             |
| Nodebox `0.1.8`                                      | Sustainable Use License 1.0, CodeSandbox B.V. The installed package points to its own LICENSE. The terms limit use and redistribution, including free redistribution for non-commercial purposes. [License](https://github.com/Sandpack/nodebox-runtime/blob/main/packages/nodebox/LICENSE) |
| CodeMirror 6, React, Vite                            | MIT. Exact package versions and tarball integrity are recorded in [pnpm-lock.yaml](pnpm-lock.yaml). [CodeMirror](https://codemirror.net/) · [React](https://github.com/facebook/react/blob/main/LICENSE) · [Vite](https://github.com/vitejs/vite/blob/main/LICENSE)                         |
| Tauri and its JS plugins                             | MIT or Apache-2.0 for the direct JS packages. Native crates are separately resolved in [Cargo.lock](src-tauri/Cargo.lock). [Tauri](https://github.com/tauri-apps/tauri)                                                                                                                     |

Other direct runtime packages declare MIT, Apache-2.0, BSD-3-Clause, ISC, or a dual-license option, including JSZip (MIT or GPL-3.0-or-later). Package copyright statements and license files accompany their respective distributions. The dependency list in this notice summarizes the source review. It does not replace the exact component notices required for a release artifact.

Some design references and brand names are inherited through Open Builder's design catalog. Their inclusion does not transfer trademark rights or imply endorsement. See the catalog entry and original source when reusing an individual reference. [Design catalog](public/design-systems/catalog.json)

## Source tree and application builds

The tracked source declares Nodebox as a dependency and contains integration code. Installation fetches Nodebox separately under its own terms. Today's built static UI contains Nodebox and Sandpack React in a lazy chunk even though the static preview uses the loopback runtime. Distribution of current Builder builds, including Pages, web archives, containers, and native packages, is on hold. Resolve Nodebox licensing for the intended distribution or produce a verified build without the restricted code. Before distributing an approved artifact, supply the relevant license texts, notices, and GPLv3 Corresponding Source.

The sandbox's user-project **Download source** export is a separate operation. Check the user project and any included assets for their own licensing obligations.
