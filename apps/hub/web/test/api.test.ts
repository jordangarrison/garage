import { assert, it } from '@effect/vitest'
import { CalendarEventWrite, DayNoteWrite, ListSourcesResponse } from '@garage/calendar'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { HubApi } from '../src/api.js'

const eventWrite = CalendarEventWrite.make({
  title: 'Example event',
  description: '',
  location: '',
  startAtMs: 100,
  endAtMs: 200,
  allDay: false,
  memberIds: [],
})
const event = { ...eventWrite, id: 'sample/event', sourceId: 'local', externalId: null }
const edited = { ...eventWrite, title: 'Updated example' }
const dayNote = DayNoteWrite.make({ text: 'Example note', strokes: [[{ x: 0.2, y: 0.3 }]] })
const savedNote = { ...dayNote, dateIso: '2026-12-05', updatedAtMs: 300 }
const health = { ok: true, demoMode: false }
const bootstrap = { members: [], demoMode: false, feeds: [{ id: 'sample-feed', title: 'Example item' }] }
const sources = ListSourcesResponse.make([
  { id: 'local', name: 'Local', provider: 'local', lastSyncAt: null, isActive: true },
])
const synced = { syncedSources: 0, skippedSources: 1 }

const fakeHttp = HttpClient.make((request, url) =>
  Effect.gen(function* () {
    const response = yield* Match.value(`${request.method} ${url.pathname}`).pipe(
      Match.when('GET /api/hub/health', () => Effect.succeed(Response.json(health))),
      Match.when('GET /api/hub/bootstrap', () => Effect.succeed(Response.json(bootstrap))),
      Match.when('GET /api/calendar/events', () =>
        Effect.sync(() => {
          assert.strictEqual(url.searchParams.get('startAtMs'), '0')
          assert.strictEqual(url.searchParams.get('endAtMs'), '500')
          return Response.json([event])
        })
      ),
      Match.when('GET /api/calendar/events/sample%2Fevent', () => Effect.succeed(Response.json(event))),
      Match.when('POST /api/calendar/events', () =>
        Effect.gen(function* () {
          const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
          const body = yield* Effect.promise(() => webRequest.json())
          const payload = yield* Schema.decodeUnknownEffect(CalendarEventWrite)(body).pipe(Effect.orDie)
          assert.deepStrictEqual(payload, eventWrite)
          return Response.json(event, { status: 201 })
        })
      ),
      Match.when('PUT /api/calendar/events/sample%2Fevent', () =>
        Effect.gen(function* () {
          const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
          const body = yield* Effect.promise(() => webRequest.json())
          const payload = yield* Schema.decodeUnknownEffect(CalendarEventWrite)(body).pipe(Effect.orDie)
          assert.deepStrictEqual(payload, edited)
          return Response.json({ ...event, ...edited })
        })
      ),
      Match.when('DELETE /api/calendar/events/sample%2Fevent', () =>
        Effect.succeed(new Response(null, { status: 204 }))
      ),
      Match.when('GET /api/calendar/day-notes/2026-12-05', () => Effect.succeed(Response.json(null))),
      Match.when('GET /api/calendar/day-notes/2026-12-06', () =>
        Effect.succeed(Response.json({ ...savedNote, dateIso: '2026-12-06' }))
      ),
      Match.when('PUT /api/calendar/day-notes/2026-12-05', () =>
        Effect.gen(function* () {
          const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
          const body = yield* Effect.promise(() => webRequest.json())
          const payload = yield* Schema.decodeUnknownEffect(DayNoteWrite)(body).pipe(Effect.orDie)
          assert.deepStrictEqual(payload, dayNote)
          return Response.json(savedNote)
        })
      ),
      Match.when('GET /api/calendar/sources', () => Effect.succeed(Response.json(sources))),
      Match.when('POST /api/calendar/sync', () => Effect.succeed(Response.json(synced))),
      Match.orElse(() => Effect.succeed(new Response(null, { status: 404 })))
    )
    return HttpClientResponse.fromWeb(request, response)
  })
).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl('https://hub.example')))

const apiLayer = HubApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, fakeHttp)))

it.effect('reads Hub metadata without adding demo members to an empty response', () =>
  Effect.gen(function* () {
    const api = yield* HubApi
    const status = yield* api.getHealth()
    const metadata = yield* api.getBootstrap()
    assert.deepStrictEqual(status, health)
    assert.deepStrictEqual(metadata, bootstrap)
  }).pipe(Effect.provide(apiLayer))
)

it.effect('lists, creates, reads, updates, and deletes events using the Calendar HTTP contract', () =>
  Effect.gen(function* () {
    const api = yield* HubApi
    const listed = yield* api.listEvents({ startAtMs: 0, endAtMs: 500 })
    const created = yield* api.createEvent(eventWrite)
    const found = yield* api.getEvent(event.id)
    const updated = yield* api.updateEvent(event.id, edited)
    const deleted = yield* api.deleteEvent(event.id)
    const failure = yield* Effect.flip(api.getEvent('missing'))
    assert.deepStrictEqual(listed, [event])
    assert.deepStrictEqual(created, event)
    assert.deepStrictEqual(found, event)
    assert.deepStrictEqual(updated, { ...event, ...edited })
    assert.isUndefined(deleted)
    assert.strictEqual(failure._tag, 'HubApiError')
  }).pipe(Effect.provide(apiLayer))
)

it.effect('round-trips day notes with ink and matches the sources and sync endpoints', () =>
  Effect.gen(function* () {
    const api = yield* HubApi
    const missing = yield* api.getDayNote(savedNote.dateIso)
    const saved = yield* api.upsertDayNote(savedNote.dateIso, dayNote)
    const otherNote = yield* api.getDayNote('2026-12-06')
    const listedSources = yield* api.listSources()
    const syncResult = yield* api.triggerSync()
    assert.deepStrictEqual(missing, Option.none())
    assert.deepStrictEqual(saved, savedNote)
    assert.deepStrictEqual(otherNote, Option.some({ ...savedNote, dateIso: '2026-12-06' }))
    assert.deepStrictEqual(listedSources, sources)
    assert.deepStrictEqual(syncResult, synced)
  }).pipe(Effect.provide(apiLayer))
)
