# Vendored maintainer-kit

This directory is a vendored copy of
[maintainer-kit](https://github.com/mq050831/maintainer-kit) v1.2.0
(commit `bd708e1`), the zero-dependency TypeScript CLI that powers
Maintainer Copilot's analysis.

Contents:

| Path | What |
| --- | --- |
| `dist/` | Compiled CLI (`dist/cli.js` is the entry point), test files stripped |
| `package.json` | Upstream manifest; the CLI reads its version from here |
| `LICENSE` | MIT licence, same as upstream |

Maintainer Copilot runs this CLI as a subprocess and parses its
`--json` output. It is never modified in place; to update, rebuild
maintainer-kit upstream and re-copy `dist/` (excluding `*.test.js`),
`package.json`, and `LICENSE`.

Set `MAINTAINER_KIT_CLI` to override the CLI path, for example to use a
live maintainer-kit checkout during development.
