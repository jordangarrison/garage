# Contributing

## Setup

### With Nix (recommended)

Install Nix and direnv. The flake exposes `devShells.default` with `bun` and
the full toolchain.

```sh
direnv allow      # first time only, trusts .envrc
bun install       # install workspace dependencies and git hooks
bun run validate  # fast local gate (mirrors CI's first job)
```

### Without Nix

Install `bun` yourself, then run the same commands. Git hooks install
automatically through the `prepare` script (`lefthook`).

```sh
bun install
bun run validate
```

## Stack

- Bun pinned by `packageManager` in the root `package.json`; keep it aligned
  with the Nix dev shell's `bun --version`.
- TypeScript `7.1.0-beta`, Bun, and one exact Effect v4 version across all
  first-party manifests (currently `4.1.5`).
- Effect Full Stack: `effect`, `@effect/ui`, `@effect/platform-*`,
  `@effect/sql-*`, `effect/http-api`, `effect/rpc`.
- Tests: `vitest` plus `@effect/vitest` for Effect matchers and `it.effect`.
- Typecheck: `effect-tsgo tsrs --noEmit`, the Effect-patched tsrs checker from
  `@effect/tsgo`. Every Effect language-service diagnostic is an error.
- Lint: `oxlint` (type-aware, with `anti-slop-effect`, `oxlint-plugin-effect`,
  and `@enfect/oxlint`, warnings denied).
- Dead-code and boundary analysis: `fallow`.
- Format: `oxfmt` (via `ultracite/oxfmt`).
- Structural lint: `ast-grep` (`rules/shared` and `rules/effect`).
- See [ADR 0003](docs/adr/0003-strict-static-analysis.md) for the policy.

## The validation gate

`bun run validate` is an alias for `bun run validate:fast`, the canonical pre-PR
gate. It runs, in order: typecheck, lint, Fallow dead-code analysis, format
check, ast-grep scan, ast-grep rule tests, and Vitest.

`bun run validate:release` adds all workspace builds and Nix flake/dev-shell
smoke tests. Run it for shared runtime, dependency, build, Nix, and deployment
changes.

### Focused vs. full validation

| When | Command | Why |
| --- | --- | --- |
| Iterating in one workspace | `bun run --filter '@garage/<svc>' typecheck` | Fast typecheck of one package |
| Running one workspace's tests | `bun run --filter '@garage/<svc>' test` | Only that package's vitest suite |
| Targeting a single test file | `bunx vitest run <file>` | Tightest red-green loop |
| Before commit / PR | `bun run validate` | Full fast gate |
| Shared / Nix / release changes | `bun run validate:release` | Fast gate + builds + Nix smoke |

### Dead-code policy

`bun run dead-code` runs a zero-baseline Fallow pass checking reachability,
dependencies, imports, cycles, boundaries, policy rules, and suppressions,
including tests.

Runtime entry points and narrow exceptions live in `.fallowrc.json` and are
locked by `scripts/fallow-policy.test.ts`; do not add broad ignores or issue
baselines.

### Exceptions

Fix the cause of a finding. When a rule is wrong for one line, suppress only
that line and state the reason in a comment above it:
`// @effect-diagnostics-next-line <rule>:off`,
`// oxlint-disable-next-line <rule> -- <reason>`, or
`// ast-grep-ignore: <rule>`. Unused suppressions fail lint. To use a new
unstable Effect module, add it to `allowedUnstableApis` in
`tsconfig.base.json` in a reviewed change.

## Committing

Use [conventional commits](https://www.conventionalcommits.org/). Commitlint
validates commit messages via `lefthook`.

## Going deeper

- [docs/how-to/add-a-workspace.md](docs/how-to/add-a-workspace.md) — add a new
  workspace.
- [docs/reference/conventions.md](docs/reference/conventions.md) — repo-wide
  conventions.
- [docs/guardrails/README.md](docs/guardrails/README.md) — judgment the lints
  cannot check.
- [CONTEXT-MAP.md](CONTEXT-MAP.md) — bounded-context ownership and routing.
- [AGENTS.md](AGENTS.md) — root router for agents working in this repo.
