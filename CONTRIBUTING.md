# Contributing to slapps builder

Work from the `slapps-builder` branch. Use Node.js 24 or 25 and pnpm 11.

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```

Use synthetic projects and mock SSE for automated agent tests. Confirm that editor, storage, agent and preview use the canonical files and assets. Preserve the separation between the Builder and Runtime origins. New project capabilities belong to the single static architecture. [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md)

Please retain the GPLv3 license and upstream notices. GitHub Actions and distribution remain disabled pending separate approval. [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
