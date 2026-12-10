# Contributing to slapps builder

Start with the [local setup](README.md#run-locally-from-source). Contributions to the Builder belong here. The commercial slapps platform and slapps sdk are separate projects.

- For bugs and feature proposals, use the relevant template under **Issues**. Include the commit, OS, profile, browser version, and a minimal example with synthetic data. Report security issues through [the security policy](SECURITY.md).
- Start from the default branch and keep changes focused. Reuse the existing project file model and static runtime contracts. Preserve storage identifiers, project formats, and original attribution unless the change explicitly requires a migration.
- Describe what changed and the checks you ran in your pull request. Keep stage reports in `docs/reports/` and link to their results from the relevant documentation.
- By contributing, you agree to license your contribution under the repository's [GPLv3](LICENSE). Keep third-party copyright and license notices and document new dependencies in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Code of Conduct

By participating in this project, you agree to abide by the following guidelines.

- Respect all participants and maintain friendly, constructive communication
- Accept constructive criticism and focus on what's best for the project
- Do not post any discriminatory, harassing, or inappropriate content

## Commit Convention

This project follows [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

```
<type>(<scope>): <short description>

[optional body]

[optional related issue]
```

### Commit Types

| Type       | Description                                 |
| ---------- | ------------------------------------------- |
| `feat`     | New feature                                 |
| `fix`      | Bug fix                                     |
| `docs`     | Documentation changes                       |
| `style`    | Code formatting (no functional changes)     |
| `refactor` | Refactoring (no new features, no bug fixes) |
| `perf`     | Performance optimization                    |
| `chore`    | Build process or tooling changes            |

### Examples

```bash
feat(generator): add regex search support for search_in_files
fix(chat): fix mobile message list scroll issue
docs: update model configuration in README
refactor(store): migrate session persistence to Zustand middleware
```

## Code Style

- Use TypeScript, avoid `any` (add a comment explaining the reason if necessary)
- Use functional components with React Hooks
- Use PascalCase for components and camelCase for utility functions
- Keep code concise and avoid over-abstraction
- When adding a tool, define its capability in `src/lib/ai/tools-schema.ts`, schema visibility and execution authorization must derive from the same policy

## Local checks

```powershell
pnpm typecheck
pnpm build:static
pnpm build:check
pnpm test:static
pnpm test:frontend
pnpm workflow:check
```

Install Microsoft Edge for the static browser tests. Free ports 53193 and 53194 so Playwright can start both servers. The static suite uses a mock model provider. Use LF in test fixtures for byte-exact ZIP comparisons. On Windows, a fresh clone made with `git clone --config core.autocrlf=false` preserves the repository's line endings. Compare frontend failures with the [Stage 1.1 baseline](docs/reports/stage-01.1.md). Run `pnpm build` separately to check the inherited standard web profile. Rust and the Tauri toolchain are required for `pnpm test:rust` and desktop packaging.

For version changes, run `pnpm version:sync` and `pnpm version:check` from a checkout with LF in `Cargo.lock`. Add user-visible changes to the `Unreleased` section of `CHANGELOG.md`.

Keep public distribution workflows gated until the distribution decision in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) is resolved.
