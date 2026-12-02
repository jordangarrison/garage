# Calendar package

Read [CONTEXT.md](CONTEXT.md) before changing the calendar domain.

- Keep the API and schemas safe to import from the browser. Choose the SQLite file, HTTP client, credentials, and random service in the application composition root.
- Never put real calendar IDs, personal data, or credentials in demo data or tests.
- Run workspace typecheck, tests and format, then lint and ast-grep on this package. See the root instructions for the full validation gate.
