# Repository Engineering

## Purpose

Repository Engineering is the supporting context that makes independently owned
Garage workspaces buildable, testable, reviewable, reproducible, and releasable.
It owns the engineering harness, not product behavior.

## Ubiquitous language

- **Workspace**: an independently owned package or app under `packages/*` or
  `apps/*`.
- **Validation gate**: `bun run validate`, the fast pre-commit sequence of
  typecheck, lint, Fallow dead-code analysis, format check, ast-grep, rule
  tests, and Vitest.
- **Release-grade validation**: `bun run validate:release`, which adds
  deliverable builds and Nix smoke tests.
- **Structural rule**: an ast-grep policy under `rules/` with executable
  fixtures under `rule-tests/`.
- **Artifact input**: a root file whose change can alter multiple workspace or
  Nix deliverables, including locks and shared TypeScript configuration.

## Responsibilities

- Root Bun workspace, TypeScript, lint, dead-code, format, test, ast-grep, hook,
  and commit configuration.
- Cross-workspace policy and compatibility tests under `scripts/`.
- CI validation workflows.
- Bun and Nix dev-shell and smoke testing.
- Repository-wide contribution, agent-routing, conventions, guardrail, how-to,
  and ADR documentation.

## Invariants and compatibility contracts

- First-party Effect runtime packages share one exact version
  (`scripts/effect-pins.test.ts`).
- Every structural rule has a matching rule test; ast-grep must not duplicate an
  oxlint Effect-plugin rule.
- Every Effect language-service diagnostic that the installed `@effect/tsgo`
  declares is configured, and all but `apiStabilityLeak` are errors
  (`scripts/effect-diagnostics.test.ts`).
- Fallow runs without an issue baseline across the repository
  (`scripts/fallow-policy.test.ts`).
- Conventional commits are enforced.
