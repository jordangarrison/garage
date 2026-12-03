import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import {
  CalendarEvent,
  CalendarEventWrite,
  CalendarRepo,
  calendarSyncDisabled,
  DayNote,
  DayNoteWrite,
  demoMembers,
  ListEventsResponse,
  seedDemoCalendar,
} from '@garage/calendar'
import {
  Checklist,
  ChecklistCheck,
  ChecklistRepo,
  ChecklistWrite,
  ListChecklistsResponse,
  seedDemoChecklists,
  ToggleCheckWrite,
} from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { HubBootstrap, HubHealth } from '../src/api.js'
import { ExternalFeed, externalFeedDisabled } from '../src/feed.js'
import { buildHubRouter } from '../src/server.js'

const repos = Layer.merge(CalendarRepo.layer, ChecklistRepo.layer).pipe(
  Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto])
)

const makeClient = Effect.fn('hub.test.makeClient')(function* ({
  demoMode = true,
  webDist = Option.none<string>(),
  feed = externalFeedDisabled,
}: {
  demoMode?: boolean
  webDist?: Option.Option<string>
  feed?: Layer.Layer<ExternalFeed>
} = {}) {
  const seedDemo = Effect.andThen(seedDemoCalendar(), seedDemoChecklists())
  const storage = Layer.effectDiscard(demoMode ? seedDemo : Effect.void).pipe(Layer.provideMerge(repos))
  const routes = buildHubRouter({ demoMode, webDist }).pipe(
    Layer.provide([storage, calendarSyncDisabled, feed, BunHttpServer.layerHttpServices])
  )
  const { handler } = yield* Effect.acquireRelease(
    Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
    ({ dispose }) => Effect.promise(dispose)
  )
  return (path: string, init?: RequestInit) =>
    Effect.promise(() => handler(new Request(`http://localhost${path}`, init)))
})

const readJson = <A>(response: Response, schema: Schema.Codec<A, unknown>) =>
  Effect.promise(() => response.json()).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))

const jsonHeaders = { 'Content-Type': 'application/json' }

it.effect('reports health and bootstraps demo members with an empty default feed', () =>
  Effect.gen(function* () {
    const send = yield* makeClient()
    const health = yield* send('/api/hub/health')
    assert.strictEqual(health.status, 200)
    const status = yield* readJson(health, HubHealth)
    assert.deepEqual(status, { ok: true, demoMode: true })

    const bootstrap = yield* send('/api/hub/bootstrap')
    assert.strictEqual(bootstrap.status, 200)
    const metadata = yield* readJson(bootstrap, HubBootstrap)
    assert.deepEqual(metadata, { members: demoMembers, demoMode: true, feeds: [] })
  })
)

it.effect('omits demo members outside demo mode and reads items from the configured feed', () =>
  Effect.gen(function* () {
    const feeds = [{ id: 'item-1', title: 'Example item', url: 'https://example.com/item' }]
    const send = yield* makeClient({
      demoMode: false,
      feed: Layer.succeed(ExternalFeed, { listItems: Effect.succeed(feeds) }),
    })
    const bootstrap = yield* send('/api/hub/bootstrap')
    assert.strictEqual(bootstrap.status, 200)
    const metadata = yield* readJson(bootstrap, HubBootstrap)
    assert.deepEqual(metadata, { members: [], demoMode: false, feeds })
  })
)

it.effect('lists Calendar events seeded into the same database used by the server', () =>
  Effect.gen(function* () {
    const send = yield* makeClient()
    const response = yield* send('/api/calendar/events?startAtMs=0&endAtMs=8640000000000000')
    assert.strictEqual(response.status, 200)
    const events = yield* readJson(response, ListEventsResponse)
    assert.deepEqual(
      Arr.map(events, (event) => event.id),
      ['demo-breakfast', 'demo-library', 'demo-game']
    )
  })
)

it.effect('serves seeded checklists only in demo mode', () =>
  Effect.gen(function* () {
    const demo = yield* makeClient()
    const response = yield* demo('/api/checklists')
    assert.strictEqual(response.status, 200)
    const checklists = yield* readJson(response, ListChecklistsResponse)
    assert.deepStrictEqual(
      Arr.map(checklists, ({ title }) => title),
      ['Morning Routine']
    )

    const live = yield* makeClient({ demoMode: false })
    const empty = yield* live('/api/checklists')
    assert.strictEqual(empty.status, 200)
    const liveChecklists = yield* readJson(empty, ListChecklistsResponse)
    assert.deepStrictEqual(liveChecklists, [])
  })
)

it.effect('creates a checklist and saves an item check through the Hub router', () =>
  Effect.gen(function* () {
    const send = yield* makeClient({ demoMode: false })
    const draft: ChecklistWrite = {
      title: 'Daily Tasks',
      subtitle: '',
      schedule: 'daily',
      pinnedToBoard: true,
      items: ['Put away supplies'],
    }
    const body = yield* Schema.encodeEffect(Schema.fromJsonString(ChecklistWrite))(draft)
    const created = yield* send('/api/checklists', { method: 'POST', headers: jsonHeaders, body })
    assert.strictEqual(created.status, 201)
    const saved = yield* readJson(created, Checklist)
    assert.strictEqual(saved.title, draft.title)
    const item = yield* Effect.fromNullishOr(saved.items[0])

    const toggle = { itemId: item.id, dateIso: '2024-02-26', checked: true }
    const checkBody = yield* Schema.encodeEffect(Schema.fromJsonString(ToggleCheckWrite))(toggle)
    const checked = yield* send(`/api/checklists/${saved.id}/checks`, {
      method: 'PUT',
      headers: jsonHeaders,
      body: checkBody,
    })
    assert.strictEqual(checked.status, 200)
    const check = yield* readJson(checked, ChecklistCheck)
    assert.include(check, { ...toggle, checklistId: saved.id })
  })
)

it.effect('creates, reads, and deletes a Calendar event', () =>
  Effect.gen(function* () {
    const send = yield* makeClient()
    const event = {
      title: 'Example event',
      description: '',
      location: '',
      allDay: false,
      startAtMs: 100,
      endAtMs: 200,
      memberIds: ['alex'],
    }
    const body = yield* Schema.encodeEffect(Schema.fromJsonString(CalendarEventWrite))(event)
    const created = yield* send('/api/calendar/events', { method: 'POST', headers: jsonHeaders, body })
    assert.strictEqual(created.status, 201)
    const saved = yield* readJson(created, CalendarEvent)
    assert.include(saved, { title: event.title, startAtMs: event.startAtMs, endAtMs: event.endAtMs })

    const eventPath = `/api/calendar/events/${saved.id}`
    const loaded = yield* send(eventPath)
    assert.strictEqual(loaded.status, 200)
    const current = yield* readJson(loaded, CalendarEvent)
    assert.deepEqual(current, saved)

    const removed = yield* send(eventPath, { method: 'DELETE' })
    assert.strictEqual(removed.status, 204)
    const missing = yield* send(eventPath)
    assert.strictEqual(missing.status, 404)
  })
)

it.effect('preserves text and ordered ink strokes in a Calendar day note', () =>
  Effect.gen(function* () {
    const send = yield* makeClient()
    const notePath = '/api/calendar/day-notes/2025-01-02'
    const note: DayNoteWrite = {
      text: 'Example note',
      strokes: [
        [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        [{ x: 0, y: 0 }],
      ],
    }
    const body = yield* Schema.encodeEffect(Schema.fromJsonString(DayNoteWrite))(note)
    const written = yield* send(notePath, { method: 'PUT', headers: jsonHeaders, body })
    assert.strictEqual(written.status, 200)
    const saved = yield* readJson(written, DayNote)
    assert.strictEqual(saved.dateIso, '2025-01-02')
    assert.strictEqual(saved.text, note.text)
    assert.deepEqual(saved.strokes, note.strokes)

    const read = yield* send(notePath)
    assert.strictEqual(read.status, 200)
    const current = yield* readJson(read, DayNote)
    assert.deepEqual(current, saved)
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

    const unknownApi = yield* send('/api/hub/unknown', browserRequest)
    assert.strictEqual(unknownApi.status, 404)
    const missingAsset = yield* send('/missing.js', browserRequest)
    assert.strictEqual(missingAsset.status, 404)
    const outsideAsset = yield* send('/outside.txt')
    assert.strictEqual(outsideAsset.status, 404)
  }).pipe(Effect.provide(BunHttpServer.layerHttpServices))
)
