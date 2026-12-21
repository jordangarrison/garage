# Garage 2x2 Cube App

Read [CONTEXT.md](CONTEXT.md) before changing the Cube Worker, Durable Object, web app, or Alchemy stack.

- Keep 2x2 cube math, lessons, beginner coach logic, and RPC contracts in `@garage/cube`.
- Keep platform wiring in `apps/cube/server/src/worker.ts` and `apps/cube/alchemy.run.ts`.
- Local Worker loop: `bun run --filter @garage/cube-app dev:worker` (serves built assets + local Durable Object via Wrangler).
- Run focused checks for `@garage/cube`, `@garage/cube-server`, `@garage/cube-web`, and `@garage/cube-app` before `bun run validate`.
