# slapps builder domain context

- A conversation owns a project, its messages and its branch history.
- ProjectFiles holds text by project-relative path. ProjectAssets holds local binary resources and the references needed to retrieve them from browser storage.
- A project snapshot captures a file revision and its asset references. The history supports checkout, rollback and branching.
- A Runtime snapshot is an immutable, short-lived publication for one preview instance. It lives in the loopback HTTP service and is independent of persistent project history.
- Preview device size selects a viewport. Project support is determined by the source files and the root index.html.
- The host tool catalog is the source of the model schemas and the execution allowlist. Tool arguments and proposed file changes are checked before they can affect the editor.

[Architecture](docs/ARCHITECTURE.md) · [Security](docs/SECURITY.md)
