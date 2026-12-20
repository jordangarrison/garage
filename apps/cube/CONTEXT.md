# Garage 2x2 Cube App

## Purpose

An interactive visual 2x2 Rubik's Cube trainer built with Effect Full Stack
(`@effect/ui`, `effect/rpc`, `effect/http`) and deployed to Cloudflare Workers
with Durable Objects via Alchemy.

## Architecture

- **`@garage/cube`** (`packages/cube`): Pure 2x2 cube engine, Beginner LBL
  coach, curriculum lessons, muscle-memory drills, progress stats, and
  `CubeRpcGroup`.
- **`@garage/cube-server`** (`apps/cube/server`): Cloudflare Worker +
  `CubeProfile` Durable Object holding per-sync-code progress and optional
  PIN hash, with HMAC-SHA256 signed HttpOnly session cookies.
- **`@garage/cube-web`** (`apps/cube/web`): Interactive CSS-3D 2x2 cube
  renderer, directional move indicators, Learn/Coach/Drills/Timer modes, and
  cloud sync panel.
- **`@garage/cube-app`** (`apps/cube`): Alchemy stack (`alchemy.run.ts`)
  targeting `cube.jordangarrison.dev` in `prod` and `*.workers.dev` in
  non-prod stages, plus `wrangler.jsonc` for local Worker development.
