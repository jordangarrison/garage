# How to add a workspace

Start with ownership, not a directory template. CI discovers `packages/*` and
`apps/*` through `bun run --filter '*'`; there is no central workspace
registry.

## 1. Choose the delivery boundary

| Need | Preferred shape |
| --- | --- |
| Reusable code without an executable | Shared package under `packages/<name>`. |
| Independently deployed app, CLI, worker, or full-stack web app | Application under `apps/<name>` (optionally split into `domain`, `server`, `web`). |

## 2. Create the workspace

```sh
mkdir -p apps/<name>/src apps/<name>/test
```

Use the exact Effect version pinned in root `package.json` (enforced by
`scripts/effect-pins.test.ts`). Keep platform requirements visible so tests
can provide canned infrastructure. Cross-workspace imports use
`@garage/<pkg>`.

## 3. Wire tooling and ownership

1. Add the workspace's `CONTEXT.md` and `AGENTS.md`, then register its owned
   paths in `CONTEXT-MAP.md`.
2. Add the workspace source/test paths to root `package.json` `lint` and
   `lint:fix` scripts if not already covered.
3. Add any new runtime entry points to `.fallowrc.json` and update
   `scripts/fallow-policy.test.ts`.
4. Durable cross-context decisions belong in `docs/adr/`.

## 4. Validate

```sh
bun install
bun run --filter '@garage/<workspace>' typecheck
bun run --filter '@garage/<workspace>' test
bun run validate
bun run validate:release
```
