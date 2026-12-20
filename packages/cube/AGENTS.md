# Garage 2x2 Cube Domain

Read [CONTEXT.md](CONTEXT.md) before changing cube math, beginner lessons, solver steps, or RPC contracts.

- Keep cube state, moves, beginner coach logic, and progress schemas pure and platform-independent.
- Define all `Schema.TaggedErrorClass` errors in `src/errors.ts`.
- Run `bun run --filter @garage/cube typecheck && bun run --filter @garage/cube test` plus scoped oxlint and ast-grep before root validation.
