# ODD Feature: per-role MCP scoping

Status: closed (upstream PR #2 open, awaiting squash-merge; see L7)
Branch: `feat/role-mcp-scoping` (from `upstream/main` a7ab192; PR #2 still carries the two pre-squash commits, and no push was made, see L7)
Owner: darkrei08

## Specs

S1. A role frontmatter accepts an `mcp` field: an ordered selector list of MCP server names, with the same layer semantics as `tools`, `skills` and `extensions` (`!*` clears, `!name` removes, `name` or a glob adds). It composes over the same six layers: `defaults.global`, `defaults.project`, `global`, `project`, `role`, `call`.

S2. When the resolved `mcp` selection is empty (`mcp: []`, or `mcp: ["!*"]`), no MCP tool is reachable by that role: not declared to the model, not loadable through `tool_search`, not callable from a `codemode` script.

S3. When the resolved `mcp` selection names one or more servers, only those servers' tools stay reachable (`mcp__<server>__*`); every other MCP tool is removed.

S4. When `mcp` is omitted entirely, behaviour is unchanged: every configured MCP server's tools stay reachable, exactly as today.

S5. `pi-role <role> --diagnose` reports the resolved `mcp` selection alongside the existing metadata, without starting Pi or executing extension factories.

S6. `docs/roles.md` documents the field, its layer order, its selector semantics, and the limitation: filtering removes tools, but the MCP servers still connect and still appear in the `mcp_servers` system-prompt section, because Pi 1.5.0 has no per-server session switch.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S2, S3, S4 | developer (worktree `/root/.herdr/worktrees/pi-ext-roles/feat-role-mcp-scoping`): `src/types.ts`, `src/roles.ts`, `src/settings.ts` | d292d44 |
| T2 | S6 | developer: `docs/roles.md`, `README.md` | d292d44 |
| T3 | S1, S2, S3, S4, S5 | developer: `test/core.test.mjs`, `test/launcher.test.mjs` | d292d44 |

## Design notes

Pi 1.5.0 already matches MCP tool names in its selector engine (`dist/core/mcp-servers.js:10-23` compiles `mcp__*` globs; `dist/core/agent-session.js:1151-1157` filters the tool registry). `pi-ext-roles` therefore needs no new enforcement path: `resolveRole` derives one extra tool-selector layer and appends it to `selectorLayers.tools`, which the existing `cli-tool-bridge.js` (native launcher) and the workflow adapter already consume.

Derived layer, appended last so it wins over any role-declared tool pattern:

- `mcp` resolved to a set `S` of server names: `["!mcp__*", ...S.map(s => "mcp__" + sanitize(s) + "__*")]`
- `mcp` resolved to the empty set: `["!mcp__*"]`

The derived patterns must not be reported by `unmatchedTools`; compute that from the declared layers only.

`mcp: []` cannot stop a server from connecting: `--no-extensions` does not disable the built-in MCP extension in Pi 1.5.0 (verified: `pi-role scout`, whose extensions selector excludes every builtin, still lists all five configured servers in its `mcp_servers` section). Tool-layer filtering is the only available per-role lever.

## Log

L1 (2026-11-06, verbatim):

> attenzione a correggere le cartelle ed i fork (/root/git/ref/vekexasia/pi-ext-roles/src/types.ts:8-19, i miei fork vanno solo dentro fork e poi nome del mainteiner e poi i nomi dei repo forkati
>
> mio
> /root/git/personale/pi.dev/pi-ext-roles deve andare in /root/git/fork/vekexasia/pi-ext-roles
>
> applica la patch minima sul mio fork e dopo committa aggiorna localmente tutti i sofwatre e applicca i commit e dopo fai pr verso il repo vekexasia
>
> doev sono tutte le altre cli dei softwaare:  CLI — verificato ora: codegraph ✓ (/root/.nvm/.../bin/codegraph), gentle-ai ✓ (/root/go/bin), engram ✓, herdr ✓, gga ✓, gh ✓, docker ✓, bun ✓, node ✓, rg ✓. piewf MISSING
>
> io ho instalalto tanti software anche attraverso il mio repo setup-ai, conttrolal anceh cona ltro agente quali softare installla setup-ai e quali possono essere aggiornati o superflui per tantato son da rimuiovere ma ricordo ceh stavamo svilupapndoa nche una estensioen epr fare pi-skill-fit (analizza dove la stavamo progettando inq uale memoria e crea poi il mio repo in perosnale avviando una nuiova sessione pi agent per recuapree memoria e contesto e stato di sviluppo)
>
> non so capendo piu quantio ruoli sono presneti quanti sono duplciati, so anceh ceh vekexasia voelva separarli e lasciarlu titti in pi ext roles:  Ruoli — 20 in /root/.pi/agent/pi-ext-roles/roles/ + 12 duplicati legacy in /root/.pi/agent/roles/ che vengono shadowati (verificato: pi-role scout risolve la definizione pi-ext-roles).
>
> per i punti 6 7 e 8 in realta spessoa ccade ceh alcuni ricercatori (devono avere tuti gli mcp di ricerca e anceh di analisi e spesso alcuni di scrittura) sono utili quindi analizza emlgio come vekexasia imamigna ceh debbbendo avere questi ruoli quali comandi strupenti mcp cli eccetera

L2: repository layout corrected before any source write. Fork moved `/root/git/personale/pi.dev/pi-ext-roles` -> `/root/git/fork/vekexasia/pi-ext-roles`; both herdr worktrees repaired (`git worktree repair`); `git worktree list` and `git status` in each worktree resolve against the new path. Pre-existing edit `odd/pi-ecosystem-capability-audit/audit.md` preserved, left uncommitted.

L3: PR base fixed to `upstream/main` (a7ab192) instead of the fork's `origin/main` (ef4df70), so the upstream pull request carries only this feature and not the fork's unrelated diagnostics/odd/skillopt commits.

L4 (reconciliation): T1 was already implemented before this turn, so no source write was made. The branch lives only in the herdr worktree `/root/.herdr/worktrees/pi-ext-roles/feat-role-mcp-scoping` (git refuses a second checkout in the main tree), HEAD `c5c5da0`, clean tree. Evidence per spec: S1 field+layers `src/types.ts:11,12,18`, `src/settings.ts:28,65,67,82,88`, `src/roles.ts:33,43,61,89,100,334,341,347,356`; S2 `src/roles.ts:364-365` plus `test/core.test.mjs:45-47` and `test/launcher.test.mjs:50`; S3 `src/roles.ts:365` plus `test/core.test.mjs:42-43,49-52` and `test/launcher.test.mjs:51`; S4 `src/roles.ts:379` plus `test/core.test.mjs:55`; S5 `test/launcher.test.mjs:54-59`; S6 `docs/roles.md:46,53,184,245`, `README.md:47`. `npm test` in the worktree: build ok, 65 tests, 65 pass, 0 fail, exit 0 (2026-11-07). Open discrepancies: the branch carries two commits (`b51e628` diagnostics prerequisite + `c5c5da0`), so L3's "one clean commit" no longer holds; two leftover stashes remain in that worktree (`wip restored MCP feature before applying diagnostics prerequisite`, `wip role mcp scoping before diagnostics prerequisite`) and were left untouched.

L5 (squash): history rewritten in the worktree so L3 holds. `b51e628` + `c5c5da0` -> one commit `d292d44` "feat(roles): scope MCP tools per role" on top of `a7ab192`, via `git reset --soft a7ab192` + commit (GGA pre-commit hook reviewed the 12 files and passed). Tree identity verified: `git diff c5c5da0 HEAD` is empty, and `git diff --stat a7ab192 HEAD` is unchanged at 12 files, 171 insertions, 42 deletions, so the earlier 65/65 green suite still describes this tree. Both WIP stashes dropped (`349370c`, `1d27a20`), each based on `a7ab192` and superseded by the commit; their patches are preserved at `/tmp/pi-ext-roles-stash-backup/`. Consequence: `main` still reaches the pre-squash commits through `ace304b`, so the branch no longer shares a commit with `main` and a later integration is a real merge, not a fast-forward.

L6 (independent verification, role `verifier`, workflow `a347edd8`): PASS on the squash itself. One commit `d292d44` on `a7ab192`, identical tree object to the pre-squash `c5c5da0` (`224e52c`), range still 12 files/171+/42-, and `npm test` re-run independently in the worktree: 65 tests, 65 pass, 0 fail, exit 0. Two corrections to earlier log claims. (a) L5 said no remote-tracking branch exists: false, `origin/feat/role-mcp-scoping` exists and still points at the pre-squash `c5c5da0` (pushed 2026-11-06, one day before the squash), so local and remote have diverged and any later push needs force-with-lease. What holds is that `d292d44` was never pushed. (b) L5's stash backup is weaker than described: both saved patches are byte-identical because the two stashes carried the same tracked diff, and neither includes the untracked `odd/tasks/role-mcp-scoping.md` those stashes captured; that file survives only as the copy in the main worktree. Dropped stash objects are now unreachable and gc-prunable (defaults 90 days / 2 weeks); recovery relies on the SHAs recorded in the patch filenames plus `/tmp/pi-ext-roles-stash-backup/`.

L7 (closeout, user decision = Option B): the squashed commit is not published. Upstream `vekexasia/pi-ext-roles#2` "feat(roles): scope MCP servers per role" is OPEN, not a draft, base `main`, head `darkrei08:feat/role-mcp-scoping` at `c5c5da0`, GitHub reports `MERGEABLE`, and it carries two commits (`b51e628`, `c5c5da0`). The local branch holds one commit `d292d44`, and both trees are the same object `224e52c` (`git rev-parse d292d44^{tree} c5c5da0^{tree}` identical, `git diff c5c5da0 HEAD` empty), with the suite reproduced green on that tree. The remote tip is unchanged at `c5c5da0`, so the PR content already equals the verified tree and only the history shape differs from L3. The push was refused by the gentle-pi `gitPush` guardrail (configured `block`, human-controlled, unreadable and unchangeable by model tools), and per this decision no further push attempts are made. Consequence: the upstream squash-merge is the integration path; its result equals tree `224e52c`. If upstream instead merges without squashing, local `d292d44` diverges from the published history and is disposable.

L8 (cleanup): the herdr worktree `/root/.herdr/worktrees/pi-ext-roles/feat-role-mcp-scoping` was removed with `git worktree remove` (exit 0, no `--force`; it was clean, and only ignored `dist/` and `node_modules/` were discarded with it, 191 MB). The branch ref `feat/role-mcp-scoping` survives in the main repository at `d292d44`, so it is now un-checked-out anywhere and can be re-materialised with `git worktree add <path> feat/role-mcp-scoping` if the squash is ever published. This supersedes L4's statement that the branch lives only in that worktree.
