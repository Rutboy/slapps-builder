# Security policy

slapps builder is experimental and pre-alpha. The current development branch is the target for vulnerability reports. Use the static profile on a trusted local machine with synthetic data. The loopback runtime is intended for serving local preview snapshots. It has no authentication or multi-tenant access controls.

## Reporting a vulnerability

Use **Security → Report a vulnerability** on the [slapps-builder repository](https://github.com/Rutboy/slapps-builder/security) when private vulnerability reporting is enabled. If it is unavailable, contact the maintainer through an existing private channel and arrange a way to send the details. Public issues are for non-security bugs.

Include the commit SHA, profile, OS and browser, the affected boundary, expected and actual behavior, and steps with synthetic data. Remove keys, project content, personal data and local paths from attachments before sharing them.

## Known boundaries

- Preview runs inside a sandboxed iframe with CSP. Malicious applications, resource exhaustion, browser bugs, and some navigation and side-channel cases need further evaluation.
- Provider credentials are settings of the trusted Builder origin. The model endpoint can receive prompts and allowed project files. Use trusted providers and test credentials where possible.
- Desktop, MCP, Local CLI, and standard Sandpack-based previews have separate security boundaries. The static browser checks cover the static profile.

[Detailed static threat model](docs/SECURITY.md) · [Contributing](CONTRIBUTING.md)
