import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { HubHealth } from '../src/api.js'
import { hubTestRoutes } from './fixtures.js'

const makeClient = Effect.fn('hub.test.makeClient')(function* (options?: Parameters<typeof hubTestRoutes>[0]) {
  const routes = hubTestRoutes(options)
  const { handler } = yield* Effect.acquireRelease(
    Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
    ({ dispose }) => Effect.promise(dispose)
  )
  return (path: string, init?: RequestInit) =>
    Effect.promise(() => handler(new Request(`http://localhost${path}`, init)))
})

const readJson = <A>(response: Response, schema: Schema.Codec<A, unknown>) =>
  Effect.promise(() => response.json()).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))

it.effect('reports health outside demo mode', () =>
  Effect.gen(function* () {
    const send = yield* makeClient({ demoMode: false })
    const health = yield* send('/api/hub/health')
    assert.strictEqual(health.status, 200)
    const status = yield* readJson(health, HubHealth)
    assert.deepEqual(status, { ok: true, demoMode: false })
  })
)

it.effect('serves PWA files and browser navigation without replacing API or asset 404s with HTML', () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.makeTempDirectoryScoped()
    const dist = path.join(dir, 'dist')
    const shell = '<!doctype html><title>Example Hub</title>'
    yield* fs.makeDirectory(dist)
    yield* fs.writeFileString(path.join(dist, 'index.html'), shell)
    yield* fs.writeFileString(path.join(dist, 'manifest.webmanifest'), '{}')
    const outside = path.join(dir, 'outside.txt')
    yield* fs.writeFileString(outside, 'Not part of the web build')
    yield* fs.symlink(outside, path.join(dist, 'outside.txt'))

    const send = yield* makeClient({ webDist: Option.some(dist) })
    const asset = yield* send('/manifest.webmanifest?v=1')
    assert.strictEqual(asset.status, 200)
    assert.isTrue(Str.startsWith('application/manifest+json')(asset.headers.get('content-type') ?? ''))
    const manifest = yield* Effect.promise(() => asset.text())
    assert.strictEqual(manifest, '{}')

    const browserRequest = { headers: { Accept: 'text/html' } }
    const page = yield* send('/calendar/week', browserRequest)
    assert.strictEqual(page.status, 200)
    const html = yield* Effect.promise(() => page.text())
    assert.strictEqual(html, shell)

    const health = yield* send('/api/hub/health', browserRequest)
    assert.strictEqual(health.status, 200)
    const status = yield* readJson(health, HubHealth)
    assert.deepEqual(status, { ok: true, demoMode: true })

    yield* Effect.forEach(
      ['/api/hub/bootstrap', '/api/calendar/events', '/api/checklists'],
      (route) =>
        send(route, browserRequest).pipe(
          Effect.tap((response) => Effect.sync(() => assert.strictEqual(response.status, 404)))
        ),
      { concurrency: 1, discard: true }
    )
    const unknownRpc = yield* send('/rpc/unknown', browserRequest)
    assert.strictEqual(unknownRpc.status, 404)
    const missingAsset = yield* send('/missing.js', browserRequest)
    assert.strictEqual(missingAsset.status, 404)
    const outsideAsset = yield* send('/outside.txt')
    assert.strictEqual(outsideAsset.status, 404)
  }).pipe(Effect.provide(BunHttpServer.layerHttpServices))
)
