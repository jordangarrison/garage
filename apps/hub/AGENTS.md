# Garage Hub

Read [CONTEXT.md](CONTEXT.md) before changing the Hub server or web app.

- Keep platform and provider selection in the server composition root. Test the HTTP wiring with in-memory SQLite.
- Keep Calendar behavior in `@garage/calendar`. The web app uses its schemas and the Hub HTTP contract, not server implementation modules.
- Use synthetic data in demos and tests. Keep credentials and private deployment details out of the repo.
- Run the affected workspace's typecheck, tests, and format check, plus scoped oxlint and ast-grep, before the root validation gate.
