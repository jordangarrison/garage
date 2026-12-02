# Vision

Garage is a personal software workshop: one repository for side projects, CLI
tools, full-stack Effect applications, and the packages they share.

## Why one repository

New projects should start with a working engineering system, not another round
of boilerplate. A shared Bun, TypeScript, and Effect Full Stack monorepo lets
projects reuse strict types, validation, guardrails, and common libraries.

Each project owns its domain, application code, and detailed documentation. The
repository owns the foundation that helps every project ship.

## Principles

- Build useful software, not infrastructure for its own sake.
- Use Effect Full Stack (Effect v4, `@effect/ui`, `@effect/platform-*`,
  `@effect/sql-*`, `effect/http-api`, `effect/rpc`) so backend, frontend,
  and tooling share one typed model.
- Encode repeated lessons in types, tests, lints, hooks, or documentation.
- Keep project boundaries clear, even when projects share one workshop.
- Prefer simple, explicit designs over clever indirection.
