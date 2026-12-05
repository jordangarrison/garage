import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as SqlClient from 'effect/sql/SqlClient'

import {
  CalendarNotFoundError,
  CalendarRepo,
  CalendarValidationError,
  DayNoteWrite,
  localSourceId,
  seedDemoCalendar,
} from '../src/index.js'
import { event, repoLayer, source } from './fixtures.js'

it.effect('migrates older sources and keeps their tokens and custom colors on restart', () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`CREATE TABLE calendar_sources (
      id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, provider TEXT NOT NULL, externalCalendarId TEXT,
      syncToken TEXT, lastSyncAt INTEGER, isActive INTEGER NOT NULL
    )`
    yield* sql`INSERT INTO calendar_sources VALUES ('test-old', 'Existing', 'google', 'test-calendar', 'test-cursor', 42, 1)`
    const repoLayer = CalendarRepo.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))
    const first = yield* Layer.build(repoLayer)
    const repo = Context.get(first, CalendarRepo)
    const sources = yield* repo.listSources()
    assert.deepInclude(sources, {
      id: 'test-old',
      name: 'Existing',
      provider: 'google',
      externalCalendarId: 'test-calendar',
      syncToken: 'test-cursor',
      lastSyncAt: 42,
      isActive: true,
      ownerMemberId: null,
      colorToken: 'ochre',
    })
    assert.deepInclude(sources, {
      id: localSourceId,
      name: 'Local',
      provider: 'local',
      externalCalendarId: null,
      syncToken: null,
      lastSyncAt: null,
      isActive: true,
      ownerMemberId: null,
      colorToken: 'blue',
    })
    const empty = yield* repo.getSourceRefreshToken('test-old')
    assert.deepEqual(empty, Option.none())
    const blob = new Uint8Array([4, 2])
    yield* repo.setSourceRefreshToken('test-old', blob)
    yield* repo.updateSource({ id: 'test-old', isActive: true, ownerMemberId: null, colorToken: 'green' })
    yield* repo.updateSource({ id: 'test-old', isActive: false, ownerMemberId: 'test-member' })
    const created = yield* repo.createEvent(event)
    yield* repo.updateSource({ id: localSourceId, isActive: false, ownerMemberId: 'test-member', colorToken: 'plum' })
    const rebuilt = yield* Layer.build(repoLayer)
    const reopened = Context.get(rebuilt, CalendarRepo)
    const restored = yield* reopened.getSourceRefreshToken('test-old').pipe(Effect.flatMap(Effect.fromOption))
    assert.deepEqual(new Uint8Array(restored), blob)
    const source = yield* reopened.getGoogleSource('test-old')
    assert.include(source, {
      syncToken: 'test-cursor',
      isActive: false,
      ownerMemberId: 'test-member',
      colorToken: 'green',
    })
    const local = yield* reopened
      .listSources()
      .pipe(Effect.flatMap((sources) => Effect.fromOption(Arr.findFirst(sources, ({ id }) => id === localSourceId))))
    assert.include(local, { isActive: true, ownerMemberId: null, colorToken: 'plum' })
    const events = yield* reopened.listEvents({ startAtMs: 0, endAtMs: 300 })
    assert.deepStrictEqual(events, [created])
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ':memory:' })))
)

it.effect('backfills recurring IDs after a one-time cursor reset and preserves existing assignments', () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`CREATE TABLE calendar_sources (
      id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, provider TEXT NOT NULL, externalCalendarId TEXT,
      syncToken TEXT, lastSyncAt INTEGER, isActive INTEGER NOT NULL
    )`
    yield* sql`CREATE TABLE calendar_events (
      id TEXT PRIMARY KEY NOT NULL, sourceId TEXT NOT NULL, externalId TEXT,
      startAtMs INTEGER NOT NULL, endAtMs INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE (sourceId, externalId)
    )`
    const id = 'google:11:test-source:test-occurrence'
    const legacy = {
      ...event,
      id,
      sourceId: 'test-source',
      externalId: 'test-occurrence',
      memberIds: ['test-member'],
    }
    yield* sql`INSERT INTO calendar_sources VALUES
      ('test-source', 'Example', 'google', 'test-calendar', 'test-old-cursor', 42, 1),
      ('local', 'Local', 'local', NULL, 'test-local-cursor', NULL, 1)`
    const legacyJson = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(legacy)
    yield* sql`INSERT INTO calendar_events VALUES
      (${id}, ${legacy.sourceId}, ${legacy.externalId}, ${legacy.startAtMs}, ${legacy.endAtMs}, ${legacyJson})`

    const layer = CalendarRepo.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))
    const first = yield* Layer.build(layer)
    const repo = Context.get(first, CalendarRepo)
    const migrated = yield* repo.getGoogleSource(legacy.sourceId)
    assert.include(migrated, { syncToken: null, lastSyncAt: 42 })
    const sources = yield* repo.listSources()
    assert.deepInclude(sources, {
      id: localSourceId,
      name: 'Local',
      provider: 'local',
      externalCalendarId: null,
      syncToken: 'test-local-cursor',
      lastSyncAt: null,
      isActive: true,
      ownerMemberId: null,
      colorToken: 'blue',
    })
    const oldEvent = yield* repo.getEvent(id)
    assert.deepEqual(oldEvent, { ...legacy, recurringEventId: null })

    const recurringEventId = 'test-series'
    yield* repo.applySync(migrated, {
      mode: 'replace',
      syncToken: 'test-new-cursor',
      changes: [
        { kind: 'upsert', externalId: legacy.externalId, recurringEventId, event: { ...event, memberIds: [] } },
      ],
    })
    const rebuilt = yield* Layer.build(layer)
    const reopened = Context.get(rebuilt, CalendarRepo)
    assert.equal((yield* reopened.getGoogleSource(legacy.sourceId)).syncToken, 'test-new-cursor')
    const backfilled = yield* reopened.getEvent(id)
    assert.deepEqual(backfilled, { ...legacy, recurringEventId })
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ':memory:' })))
)

it.effect('creates, reads, changes, and removes local events using half-open overlap', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const created = yield* repo.createEvent(event)
    const read = yield* repo.getEvent(created.id)
    assert.deepStrictEqual(read, {
      ...event,
      id: created.id,
      sourceId: localSourceId,
      externalId: null,
      recurringEventId: null,
    })

    const overlap = yield* repo.listEvents({ startAtMs: 199, endAtMs: 201 })
    const before = yield* repo.listEvents({ startAtMs: 99, endAtMs: 100 })
    const after = yield* repo.listEvents({ startAtMs: 200, endAtMs: 300 })
    assert.deepStrictEqual(overlap, [created])
    assert.deepStrictEqual(before, [])
    assert.deepStrictEqual(after, [])

    const changed = yield* repo.updateEvent(created.id, { ...event, title: 'Brunch', startAtMs: 500, endAtMs: 600 })
    const oldRange = yield* repo.listEvents({ startAtMs: 0, endAtMs: 300 })
    const newRange = yield* repo.listEvents({ startAtMs: 499, endAtMs: 601 })
    assert.deepStrictEqual(oldRange, [])
    assert.deepStrictEqual(newRange, [changed])
    assert.strictEqual(changed.title, 'Brunch')

    yield* repo.deleteEvent(created.id)
    const failure = yield* Effect.flip(repo.getEvent(created.id))
    assert.instanceOf(failure, CalendarNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('rejects invalid UTC all-day intervals and saves a day note with ink', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const dateIso = '2024-02-29'
    const empty = yield* repo.getDayNote(dateIso)
    assert.isTrue(Option.isNone(empty))

    const note = {
      text: 'Pack lunch',
      strokeColors: ['#DB2777'],
      strokes: [
        [
          { x: 0, y: 1 },
          { x: 0.5, y: 4 },
        ],
      ],
    }
    const write = yield* Schema.decodeUnknownEffect(DayNoteWrite)(note)
    const saved = yield* repo.upsertDayNote(dateIso, write)
    const loaded = yield* repo.getDayNote(dateIso)
    assert.deepStrictEqual(loaded, Option.some(saved))
    assert.deepStrictEqual(saved.strokes, write.strokes)
    assert.deepStrictEqual(saved.strokeColors, ['#DB2777'])

    const updatedText = yield* repo.setDayNoteText(dateIso, 'Pack a snack')
    assert.deepStrictEqual(updatedText, { ...saved, text: 'Pack a snack', updatedAtMs: updatedText.updatedAtMs })
    const loadedText = yield* repo.getDayNote(dateIso)
    assert.deepStrictEqual(loadedText, Option.some(updatedText))

    const replacement = yield* repo.upsertDayNote(dateIso, { text: '', strokes: [] })
    const latest = yield* repo.getDayNote(dateIso)
    assert.deepStrictEqual(latest, Option.some(replacement))
    assert.deepStrictEqual(replacement.strokes, [])
    assert.deepStrictEqual(replacement.strokeColors, [])

    const invalidDate = yield* Effect.flip(repo.upsertDayNote('2023-02-29', write))
    const invalidEvent = yield* Effect.flip(repo.createEvent({ ...event, allDay: true }))
    assert.instanceOf(invalidDate, CalendarValidationError)
    assert.instanceOf(invalidEvent, CalendarValidationError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('migrates legacy day notes once and lists an inclusive date range in order', () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const legacy = { dateIso: '2024-02-01', text: 'Old note', strokes: [[{ x: 40, y: 20 }]], updatedAtMs: 42 } as const
    yield* sql`CREATE TABLE calendar_day_notes (dateIso TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL)`
    const legacyJson = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(legacy)
    yield* sql`INSERT INTO calendar_day_notes VALUES (${legacy.dateIso}, ${legacyJson})`

    const layer = CalendarRepo.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))
    const first = yield* Layer.build(layer)
    const migrated = Context.get(first, CalendarRepo)
    yield* migrated.setDayNoteText('2024-03-01', 'Outside the range')
    const colored = yield* migrated.upsertDayNote('2024-02-29', {
      text: '',
      strokes: [[{ x: 0.25, y: 0.5 }], [{ x: 0.5, y: 0.5 }]],
      strokeColors: [null, '#9333EA'],
    })
    yield* migrated.setDayNoteText('2024-01-31', 'Also outside')
    const typed = yield* migrated.setDayNoteText('2024-02-12', 'A typed note')

    const rebuilt = yield* Layer.build(layer)
    const reopened = Context.get(rebuilt, CalendarRepo)
    const month = yield* reopened.listDayNotes({ startDateIso: legacy.dateIso, endDateIso: colored.dateIso })
    assert.deepStrictEqual(month, [{ ...legacy, strokeColors: [] }, typed, colored])
    const singleDay = yield* reopened.listDayNotes({ startDateIso: typed.dateIso, endDateIso: typed.dateIso })
    assert.deepStrictEqual(singleDay, [typed])
    const invalid = yield* reopened
      .listDayNotes({ startDateIso: colored.dateIso, endDateIso: legacy.dateIso })
      .pipe(Effect.flip)
    assert.instanceOf(invalid, CalendarValidationError)
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ':memory:' })))
)

it.effect('renames a calendar and keeps that name when the same Google calendar reconnects', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    yield* repo.upsertGoogleSource({ ...source, name: 'Remote summary' })
    yield* repo.updateSource({ id: source.id, isActive: true, ownerMemberId: null, name: 'Family' })
    yield* repo.updateSource({ id: localSourceId, isActive: false, ownerMemberId: null, name: 'Home' })
    yield* repo.upsertGoogleSource({ ...source, name: 'Remote summary', isActive: false })
    const renamed = yield* repo.listSources()
    const google = yield* Effect.fromOption(Arr.findFirst(renamed, ({ id }) => id === source.id))
    const local = yield* Effect.fromOption(Arr.findFirst(renamed, ({ id }) => id === localSourceId))
    assert.include(google, { name: 'Family', isActive: false })
    assert.include(local, { name: 'Home', isActive: true })
    yield* repo.upsertGoogleSource({
      ...source,
      name: 'Other calendar',
      externalCalendarId: 'other-calendar',
    })
    const replaced = yield* repo.listSources()
    const rebound = yield* Effect.fromOption(Arr.findFirst(replaced, ({ id }) => id === source.id))
    assert.strictEqual(rebound.name, 'Other calendar')
  }).pipe(Effect.provide(repoLayer))
)

it.effect('seeds relative to the clock without adding duplicate demo events', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const now = yield* Clock.currentTimeMillis
    const range = { startAtMs: now - 86_400_000, endAtMs: now + 3 * 86_400_000 }
    yield* seedDemoCalendar()
    const first = yield* repo.listEvents(range)
    yield* seedDemoCalendar()
    const second = yield* repo.listEvents(range)
    assert.deepStrictEqual(
      Arr.map(first, ({ title }) => title),
      ['Family breakfast', 'Library visit', 'Game night']
    )
    assert.deepStrictEqual(second, first)
  }).pipe(Effect.provide(repoLayer))
)
