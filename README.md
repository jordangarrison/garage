# Garage

Garage is a personal software workshop: one repository for side projects, CLI
tools, full-stack applications, and the packages they share.

Garage is a strictly typed Bun, TypeScript, and Effect Full Stack monorepo. Its
projects share one engineering system, strict static analysis, and reusable
Effect utilities so each new idea starts with a working foundation.

## Inside

- [`apps/`](apps/) contains runnable tools and full-stack applications.
- [`packages/`](packages/) contains shared libraries and service adapters.
- [`docs/`](docs/) contains repository-wide conventions, guardrails, and ADRs.
- [`rules/`](rules/) and [`tools/oxlint/`](tools/oxlint/) hold mechanical
  lint and structural rules.

For repository setup and validation, see [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
bun install
bun run validate
```
