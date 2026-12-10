# pi-ext-roles

Reusable Markdown roles for Pi, with a native `pi-role` launcher, independent resolution APIs, and an optional workflow adapter. A role supplies instructions plus model, tool, skill, extension and context defaults; Pi owns the session.

![pi-ext-roles architecture](docs/architecture.svg)

_Diagram generated with [Archify](https://github.com/tt-a1i/archify) from the pinned sources; its JSON source is [docs/architecture.architecture.json](docs/architecture.architecture.json). The library path (`discoverRoles` -> `resolveRole` -> `composeRoleConfiguration`) is independent: the launcher and the workflow adapter are two consumers of it._

[Roles guide](docs/roles.md) | [Configuration](docs/roles.md#configuration-and-resolution) | [API](docs/roles.md#source-api) | [Native CLI](docs/roles.md#native-cli) | [Workflow adapter](docs/roles.md#optional-workflow-adapter)

Requires Node.js 22.19 or newer and Pi on `PATH` for the launcher. Roles and extensions are trusted configuration, not a security sandbox. Install only code you trust.

## Install

For role contributions in Pi:

```sh
pi install npm:@piewf/pi-ext-roles
```

For the standalone `pi-role` launcher:

```sh
npm install -g @piewf/pi-ext-roles
```

Upgrading from the old workflow CLI? See the [migration guide](docs/roles.md#migrating-from-workflow-owned-roles) before installing the binary.

## Quick start

```sh
pi-role --list
pi-role reviewer --identify   # print role file path and content
pi-role reviewer --diagnose   # print resolved role metadata as JSON
pi-role reviewer
pi-role scout -p "Where is the retry logic?"
```

Create `~/.pi/agent/pi-ext-roles/roles/code-reader.md`:

```markdown
---
description: Read code and report findings without editing
tools: ['!*', read, grep, find, ls]
---
Trace the relevant code and report concrete findings. Do not edit files.
```

Then run `pi-role code-reader`. Choose a model in Pi, with `--model`, or in the role file. See the [roles guide](docs/roles.md#write-your-first-role) for aliases, resource selectors and project roles.

The optional `mcp` selector scopes MCP tools by server, for example `mcp: [codegraph]`; `mcp: []` or `mcp: ['!*']` exposes no MCP tools. Native launches enforce the selected scope with Pi's hard `--exclude-tools` registry filter; selector layers apply in this order: `defaults.global`, `defaults.project`, `global`, `project`, `role`, `call`. Configured MCP servers still connect and remain listed in Pi's `mcp_servers` system-prompt section because Pi has no per-server session switch. The optional workflow adapter preserves the selector layer in prepared configuration, but cannot pass native registry exclusions to its consumer.

## Included capabilities

Seven model-free fallback roles: `developer`, `oracle`, `researcher`, `reviewer`, `scout`, `security` and `qa`. Global and authorized project roles override those defaults.

An eighth role ships alongside them, `companion`: a read-only tutor for a project another agent is working on. It is not model-free, because explaining existing code is cheaper than writing it: it declares `model: companion-model`, so the alias has to exist in settings. The extension that drives it lives at [pi-companion](https://github.com/darkrei08/pi-companion).

`pi-role` applies a role and starts one normal Pi process. Native interactive, print/JSON, RPC and session behavior stay with Pi. See [CLI contracts and limits](docs/roles.md#native-cli).

Extensions contribute packaged roles with `registerRoleContribution`. Programmatic consumers use `discoverRoles`, `resolveRole` and `composeRoleConfiguration` to obtain definitions and options, then apply them through their own runtime. This package does not create SDK sessions or own their lifecycle.

For workflows, enable this Pi extension explicitly alongside workflows. Its optional
preparation hook preserves `agent('task', { role: 'reviewer' })` without making
workflows understand roles. The independent library and `pi-role` CLI do not
require workflows. See the [adapter and recovery contracts](docs/roles.md#optional-workflow-adapter).

## Development

```sh
npm ci
npm run check
npm run test:package
npm run test:terminal
```

Terminal checks require Python 3 and a Unix PTY. Publishing stays in [RELEASING.md](RELEASING.md).

Architecture artefacts: `graphify update .` refreshes the local code graph in `graphify-out/` (gitignored). The diagram above is generated with [Archify](https://github.com/tt-a1i/archify) from [docs/architecture.architecture.json](docs/architecture.architecture.json); regenerate it with `archify finalize architecture docs/architecture.architecture.json <output.html> --repo-root . --quality showcase`, then export `docs/architecture.svg` from the HTML.

Verification for the Archify README change: `npm run check` passed (65/65 tests), `npm run test:terminal` passed, and Archify `finalize` (showcase, repository evidence verified) plus `graphify update .` passed. `npm run test:package` was run and fails before its smoke assertions with `npm ETARGET` for `@earendil-works/pi-ai@1.9.1`, requested by the pinned `@earendil-works/pi-coding-agent@1.0.0` install in `test/packed-smoke.mjs`; this docs-only change does not touch packaging or that test.

## License

MIT
