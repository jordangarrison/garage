# Checklists package

Read [CONTEXT.md](CONTEXT.md) before changing checklist behavior.

- Keep API schemas browser-safe. Let the app supply SQLite and secure random, and choose whether to seed demo data.
- Use generic routines and items in demos and tests. Do not use real names or personal reminders.
- Run workspace typecheck, tests, and format, then scoped oxlint and ast-grep before the root validation gate.
