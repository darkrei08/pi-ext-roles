# Review rules

## Scope

`pi-ext-roles` owns role files, frontmatter parsing, resolution, precedence, contributions and the `pi-role` launcher. It does not own sessions, worktrees, retries, budgets or orchestration: those belong to the workflow consumer. A change that adds lifecycle or orchestration responsibility here is out of scope.

## TypeScript

- `strict` is on; no `any`, no non-null assertions to silence the compiler, no `as` casts outside tests.
- Public API changes keep the existing exports backward compatible; a breaking change needs an explicit justification in the diff.
- No runtime dependency added for something the standard library already does.

## Tests

- Behaviour change comes with a test in `test/*.test.mjs` that fails before and passes after.
- Run `npm run check` (typecheck plus the full suite) before proposing a change.
- Run `npm run test:package` when packaging, exports, `files` or the CLI change, and `npm run test:terminal` when the launcher's terminal path changes.
- Tests that resolve skills, roles or extension settings isolate `HOME` and `PI_CODING_AGENT_DIR` in a temporary directory.
- Assert on observable behaviour, not on internal call order.

## Security and data

- No credential, token, provider configuration or `auth.json` content in code, fixtures, logs or commit messages.
- Tool and MCP selectors are a model-declared loadout, not a security sandbox. Do not describe them as one.
- A role file never gains a write capability it does not need.

## Style

- Conventional Commits, one reviewable unit per commit, tests and docs travelling with the code.
- No comments restating the code; comment only the reason the code cannot show.
- Documentation states what was verified, with the command, and what was not run.
