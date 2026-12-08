# Garage Planner

Read [CONTEXT.md](CONTEXT.md) before changing the Planner server or web app.

- Keep Planner behavior in `@garage/planner`. Select storage and demo seeding in the server composition root.
- Publish changes after successful RPC writes. Test HTTP wiring with in-memory SQLite.
- Use synthetic data in demos and tests.
- Run the affected workspace's typecheck, tests, and format check, plus scoped oxlint and ast-grep, before root validation.
