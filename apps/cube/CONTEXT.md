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

## Learning on a physical cube

Learn, Guided Solve and Drills share a sticker guide for 2×2 through 5×5.
The dot marks the same sticker on the cube, the net and the two diagrams.
Predict first hides the destination until the learner chooses a face.
A checkpoint compares an expected position with a learner's observations.
Selecting Mine looks different opens the expected stickers in the editor.
Only accepting a validated edit replaces the guided position.

On phones the cube and current instruction stay together while the lesson
scrolls. The scanner and sticker editor also support landscape orientation.

On mobile, tap the algorithm name beside the cube to switch between the
turn hint and the complete move sequence. An arrow separates setup turns
from the main sequence. Recall mode hides the sequence until hints resume.

## OpenTelemetry traces

The Worker creates a `cube.api` span for each API request. The custom attributes
are the normalized route (`/api/other` for unknown paths) and response status.
Server failures mark the span as an error. The app adds no request bodies,
cookies, sync identifiers, or camera data. Cloudflare also generates platform
spans that can include URLs and network metadata. Review those fields and
the receiver's retention and pricing before enabling export.

Export is off by default and previews never export. To opt in, create a
[Cloudflare OpenTelemetry trace destination](https://developers.cloudflare.com/workers/observability/opentelemetry-export/)
and configure receiver credentials there. Set the GitHub environment variable
`CUBE_OTEL_DESTINATION` in `cube-production` to the destination **name** and
run Cube production from main. Verify a GET to `/api/health` produces a
`cube.api` span at the receiver with status 200. Remove the variable and
redeploy to stop exporting. The same variable works with Alchemy stage prod.

When enabled, all traces are sampled and sent without Cloudflare trace
persistence. Existing Worker logging settings stay unchanged. No browser
engagement events are collected by this instrumentation.
