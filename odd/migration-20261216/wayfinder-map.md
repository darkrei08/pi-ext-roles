# Map — pi-ext-roles: survive the server move and resume delivery

Local-markdown fallback for the Wayfinder map. The tracker path is unavailable:
`darkrei08/pi-ext-roles` has **issues disabled**, and `vekexasia/pi-ext-roles` (upstream)
is not ours to populate. No map issue, child issue or native blocking edge can exist.
Tickets are therefore listed inline with `wayfinder:<type>` labels and their blocking
edge written as text. This file is the tracker until a repository with issues enabled
takes over. The map lives at `odd/migration-20261216/wayfinder-map.md`.

## Destination

A `dev` branch that is verifiably green from a fresh clone on the new machine, with every
piece of work that lived only on the old server reachable from `origin`, and a written
record of what is still undecided.

## Notes

- Domain: Pi role resolution package (`@piewf/pi-ext-roles`), TypeScript, npm, no Docker.
- Every session reads `MIGRATION-HANDOFF.md` and `RECOVERY-MANIFEST.json` first.
- Verification vocabulary is fixed: PASS / FAIL / BLOCKED / NOT RUN / NOT VERIFIED.
- Do not resurrect `prestaged/recovery/*` branches into `dev`; they are evidence, not work.

## Decisions so far

- **Preservation shape**: three `prestaged/recovery/*` branches, pushed and SHA-verified,
  instead of one merged branch. Incompatible states stay separate.
- **Baseline**: `origin/dev` `ecb1ab6`, not the stale local `main` (`ee7d7a9`). The old
  "suite is red" finding belonged to that stale checkout; `dev` is green.
- **No new feature work**: the consolidation branch carries documentation only.
- **Dependency-install gate**: BLOCKED by local npm policy, mitigated with a
  lockfile-identical install; recorded as blocked rather than claimed as passed.
- **No git bundle**: a bundle stored on the failing server is not a backup.
- **Handoff location**: repository root, not `docs/`, because `package.json` ships the
  whole `docs/` directory to npm consumers.

## Open tickets

1. `wayfinder:grilling` — Does work tracking move to a repository whose issues are
   enabled, or does `odd/migration-20261216/` stay the tracker? Blocks ticket 2.
2. `wayfinder:task` — Run the dependency install gate on the new machine with a real
   `npm install`, then re-run `check`, `test:package`, `test:terminal`. Blocked by 1 only
   in the sense of where the result is recorded.
3. `wayfinder:grilling` — Resolve upstream PR #2 (`feat/companion-sidebar-rule`,
   docs-only, open since 2026-11-07): request review, rebase onto `dev`, or withdraw it.
4. `wayfinder:grilling` — Decide whether `feat/agent-engineering-roles-audit`
   (`be164ae`, `odd/tasks/agent-c-roles-audit.md`) belongs on `dev` or is superseded.
5. `wayfinder:task` — Delete the preserved-state branches once the new machine has
   verified them, or keep them with a retention date. Nothing is deleted today.

## Not yet specified

- Whether the fork keeps tracking upstream releases at all, or becomes self-standing. No
  decision is possible until upstream PRs #2–#6 are answered.
- Whether the workflow-adapter MCP limitation gets a test or gets documented as accepted
  behaviour.

## Out of scope

- Publishing a release, tagging, or touching `main`: this effort stops at `dev`.
- Any refactor, dependency migration, or new role feature.
- Windows and macOS verification: no such host is available here.
