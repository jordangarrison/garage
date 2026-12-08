# Planner package

Read [CONTEXT.md](CONTEXT.md) before changing Planner behavior.

- Keep schemas and rollups browser-safe. The app supplies SQL and secure random, and chooses when to seed.
- Preserve seed order and source values. Distinguish absent facts from zero costs and unresolved references from existing documents.
- Run workspace typecheck, tests, and format, then scoped oxlint and ast-grep before the root validation gate.
