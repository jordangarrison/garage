# Repository Conventions

## Workspace structure

- `packages/*` — shared libraries and adapters.
- `apps/*` — runnable CLIs, services, and full-stack applications (may split
  into `domain`, `server`, and `web` sub-workspaces).
- Each workspace owns its `AGENTS.md` and `CONTEXT.md`.

## Cross-workspace imports

Never import across workspaces via a relative path. Use the workspace's package
name (`@garage/<pkg>`), and expose each shared package's public API through
its `index.ts` barrel. Never import production code from another app.

## Type safety

No `any`, no non-null assertion (`!`), no type assertions (`as Type`,
`<Type>x`). This applies everywhere, including tests, and is enforced by oxlint.
For unknown input, decode with `Schema.decodeUnknown(...)` rather than
asserting. The ast-grep rules `no-unsafe-typecast-at-boundary` and
`no-typed-boundary-assignment` catch boundary assertions specifically.

## Effect idioms

Effect idioms are enforced mechanically by:
- Effect language-service diagnostics (`tsconfig.base.json`, all at error)
- Oxlint Effect plugins (`anti-slop-effect`, `oxlint-plugin-effect`,
  `@enfect/oxlint` in `oxlint.config.mjs`)
- Repo-specific `rules/effect/` ast-grep checks

Do not add an ast-grep rule that duplicates an oxlint plugin rule. Judgment the
lints cannot check lives in [docs/guardrails/](../guardrails/README.md).

## Package and application responsibilities

Keep platform requirements visible in adapters and select concrete
infrastructure in the application composition root (`main.ts` or `worker.ts`).
Do not seal concrete platform layers into reusable library or domain modules.

## Errors

Define every tagged error (`Schema.TaggedErrorClass`) in its package's
`errors.ts`, enforced by the `tagged-error-location` ast-grep rule. Errors are
values carried in the Effect error channel, never thrown.

## Testing

Add focused behavior tests for new or changed public behavior. Run tests through
the workspace `test` scripts or `bunx vitest run <file>`; never use `bun test`,
because `@effect/vitest`'s `it.effect` does not behave correctly under Bun's
test runner.

## Moves and deletes

No breadcrumbs. When code moves or is removed, update the callers and delete the
original. No re-export shims, no `// moved to X` comments.

## Planning docs

Date-prefixed planning docs in any `docs/` directory (for example
`docs/2026-12-02-some-plan.md`) are working artifacts. Leave them untracked
unless explicitly kept.
