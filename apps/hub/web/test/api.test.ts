import { assert, it } from '@effect/vitest'
import { CalendarEventWrite, CalendarNotFoundError, DayNoteWrite, ListSourcesResponse } from '@garage/calendar'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { HubApi } from '../src/api.js'
import { defaultHubSettings } from '../src/rpc.js'
import { hubTestApi } from './rpc-fixture.js'

const eventWrite = CalendarEventWrite.make({
  title: 'Example event',
  description: '',
  location: '',
  startAtMs: 100,
  endAtMs: 200,
  allDay: false,
  memberIds: [],
})
const event = { ...eventWrite, id: 'sample/event', sourceId: 'local', externalId: null, recurringEventId: null }
const edited = { ...eventWrite, title: 'Updated example' }
const dayNote = DayNoteWrite.make({ text: 'Example note', strokes: [[{ x: 0.2, y: 0.3 }]] })
const savedNote = { ...dayNote, dateIso: '2026-12-05', updatedAtMs: 300 }
const bootstrap = {
  members: [],
  settings: defaultHubSettings,
  demoMode: false,
  googleOAuthConfigured: false,
  feeds: [{ id: 'sample-feed', title: 'Example item' }],
}
const sources = ListSourcesResponse.make([
  {
    id: 'local',
    name: 'Local',
    provider: 'local',
    lastSyncAt: null,
    isActive: true,
    ownerMemberId: null,
    colorToken: 'blue',
  },
])
const synced = { syncedSources: 0, skippedSources: 1 }

const apiLayer = hubTestApi(
  Effect.succeed({
    'hub.bootstrap': () => Effect.succeed(bootstrap),
    'calendar.listEvents': (range) =>
      Effect.sync(() => {
        assert.deepStrictEqual(range, { startAtMs: 0, endAtMs: 500 })
        return [event]
      }),
    'calendar.getEvent': ({ id }) =>
      id === event.id ? Effect.succeed(event) : Effect.fail(CalendarNotFoundError.make({ message: 'Event not found' })),
    'calendar.createEvent': (payload) =>
      Effect.sync(() => {
        assert.deepStrictEqual(payload, eventWrite)
        return event
      }),
    'calendar.updateEvent': ({ id, event: payload }) =>
      Effect.sync(() => {
        assert.strictEqual(id, event.id)
        assert.deepStrictEqual(payload, edited)
        return { ...event, ...payload }
      }),
    'calendar.deleteEvent': ({ id }) => Effect.sync(() => assert.strictEqual(id, event.id)),
    'calendar.getDayNote': ({ dateIso }) => Effect.succeed(dateIso === '2026-12-06' ? { ...savedNote, dateIso } : null),
    'calendar.upsertDayNote': ({ dateIso, note }) =>
      Effect.sync(() => {
        assert.strictEqual(dateIso, savedNote.dateIso)
        assert.deepStrictEqual(note, dayNote)
        return savedNote
      }),
    'calendar.listSources': () => Effect.succeed(sources),
    'calendar.triggerSync': () => Effect.succeed(synced),
  })
)

it.effect('reads Hub metadata without adding demo members to an empty response', () =>
  Effect.gen(function* () {
    const api = yield* HubApi
    const metadata = yield* api.getBootstrap
    assert.deepStrictEqual(metadata, bootstrap)
  }).pipe(Effect.provide(apiLayer))
)

it.effect('lists, creates, reads, updates, and deletes events using the Calendar RPC contract', () =>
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
    const listedSources = yield* api.listSources
    const syncResult = yield* api.triggerSync
    assert.deepStrictEqual(missing, Option.none())
    assert.deepStrictEqual(saved, savedNote)
    assert.deepStrictEqual(otherNote, Option.some({ ...savedNote, dateIso: '2026-12-06' }))
    assert.deepStrictEqual(listedSources, sources)
    assert.deepStrictEqual(syncResult, synced)
  }).pipe(Effect.provide(apiLayer))
)
