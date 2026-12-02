# Repository Engineering Instructions

This context owns root tooling and manifests, `scripts/`, `rules/`,
`rule-tests/`, `tools/`, `.github/`, and repository-wide engineering
documentation.

## Read first

- [Domain and boundaries](CONTEXT.md)
- [Repository conventions](../reference/conventions.md)
- [Contribution and validation guide](../../CONTRIBUTING.md)
- [Guardrails](../guardrails/README.md)
- [System-wide ADRs](../adr/)

## Local constraints

- Never edit generated dependency/build output.
- Do not add an ast-grep rule that duplicates an oxlint Effect-plugin rule;
  every structural rule needs fixtures.
- Treat root artifact inputs as cross-workspace risks.

## Validation

- Focused scripts: `bunx vitest run scripts/<file>.test.ts`
- Structural rules: `bun run ast-grep && bun run ast-grep:test`
- Repository gate: `bun run validate`
- Build, dependency, Nix, or release changes: `bun run validate:release`

Use conventional commits.
