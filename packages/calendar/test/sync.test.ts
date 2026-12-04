import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'

import {
  CalendarReadOnlyError,
  CalendarRepo,
  CalendarSyncError,
  CalendarSyncProvider,
  CalendarValidationError,
  calendarSyncDisabled,
  syncCalendars,
} from '../src/index.js'
import type { CalendarSyncBatch, CalendarSyncChange } from '../src/index.js'
import { event, repoLayer, source } from './fixtures.js'

const fakeProvider = Layer.succeed(CalendarSyncProvider, {
  pull: ({ syncToken }) => {
    if (syncToken === null) {
      const first: CalendarSyncBatch = {
        mode: 'replace',
        syncToken: 'cursor-first',
        changes: [
          { kind: 'upsert', externalId: 'demo-removed', event },
          { kind: 'upsert', externalId: 'demo-changed', event },
        ],
      }
      return Effect.succeedSome(first)
    }
    const second: CalendarSyncBatch = {
      mode: 'incremental',
      syncToken: 'cursor-second',
      changes: [
        { kind: 'delete', externalId: 'demo-removed' },
        { kind: 'upsert', externalId: 'demo-changed', event: { ...event, title: 'Changed event' } },
      ],
    }
    return Effect.succeedSome(second)
  },
})

it.effect('imports then updates and deletes by cursor without touching local events', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const local = yield* repo.createEvent(event)
    yield* repo.upsertGoogleSource(source)
    yield* repo.upsertGoogleSource({ ...source, id: 'demo-inactive', isActive: false })
    const range = { startAtMs: 0, endAtMs: 300 }

    const first = yield* syncCalendars
    const firstEvents = yield* repo.listEvents(range)
    assert.deepStrictEqual(first, { syncedSources: 1, skippedSources: 0 })
    assert.lengthOf(firstEvents, 3)
    const imported = yield* Effect.fromOption(Arr.findFirst(firstEvents, (item) => item.externalId === 'demo-changed'))
    const readOnly = yield* Effect.flip(repo.deleteEvent(imported.id))
    assert.instanceOf(readOnly, CalendarReadOnlyError)

    const second = yield* syncCalendars
    const secondEvents = yield* repo.listEvents(range)
    assert.deepStrictEqual(second, first)
    assert.includeDeepMembers(secondEvents, [local, { ...imported, title: 'Changed event' }])
    assert.lengthOf(secondEvents, 2)
    const sources = yield* repo.listSources()
    const synced = Arr.findFirst(sources, ({ id }) => id === source.id)
    assert.strictEqual(Option.map(synced, ({ syncToken }) => syncToken).pipe(Option.getOrNull), 'cursor-second')
  }).pipe(Effect.provide([repoLayer, fakeProvider]))
)

const occurrence = (externalId: string, recurringEventId = 'test-series') =>
  ({ kind: 'upsert', externalId, recurringEventId, event: { ...event, memberIds: [] } }) satisfies CalendarSyncChange

it.effect('assigns existing and future occurrences and keeps a single-occurrence override through sync', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const otherSource = { ...source, id: 'other-source', externalCalendarId: 'other-calendar' }
    yield* repo.upsertGoogleSource(source)
    yield* repo.upsertGoogleSource(otherSource)
    const first = occurrence('test-first')
    const second = occurrence('test-second')
    const third = occurrence('test-third')
    const unrelated = occurrence('test-unrelated', 'other-series')
    const sync = (batch: CalendarSyncBatch) =>
      repo.getGoogleSource(source.id).pipe(Effect.flatMap((current) => repo.applySync(current, batch)))
    yield* sync({ mode: 'replace', syncToken: 'test-initial', changes: [first, second, unrelated] })
    const other = yield* repo.getGoogleSource(otherSource.id)
    yield* repo.applySync(other, {
      mode: 'replace',
      syncToken: 'test-other',
      changes: [first],
    })
    const range = { startAtMs: 0, endAtMs: 300 }
    const events = yield* repo.listEvents(range)
    const selected = yield* Effect.fromOption(
      Arr.findFirst(events, ({ sourceId, externalId }) => sourceId === source.id && externalId === first.externalId)
    )
    const seriesMembers = ['test-member']
    const saved = yield* repo.updateEvent(selected.id, {
      ...first.event,
      memberIds: seriesMembers,
      applyMembersToSeries: true,
    })
    assert.deepEqual(saved.memberIds, seriesMembers)
    const assigned = yield* repo.listEvents(range)
    assert.lengthOf(assigned, 4)
    for (const current of assigned) {
      const isSameSeries = current.sourceId === source.id && current.recurringEventId === selected.recurringEventId
      assert.deepEqual(current.memberIds, isSameSeries ? seriesMembers : [])
    }

    yield* repo.updateEvent(selected.id, { ...first.event, applyMembersToSeries: false })
    const readSeries = repo.listEvents(range).pipe(
      Effect.map((rows) =>
        Arr.map(
          Arr.filter(rows, (row) => row.sourceId === source.id && row.recurringEventId === selected.recurringEventId),
          ({ externalId, memberIds }) => ({ externalId, memberIds })
        )
      )
    )
    const singleOverride = { externalId: first.externalId, memberIds: [] }
    const inherited = { externalId: second.externalId, memberIds: seriesMembers }
    const edited = yield* readSeries
    assert.sameDeepMembers(edited, [singleOverride, inherited])
    yield* sync({ mode: 'incremental', syncToken: 'test-incremental', changes: [first, third] })
    const expected = [singleOverride, inherited, { externalId: third.externalId, memberIds: seriesMembers }]
    const updated = yield* readSeries
    assert.sameDeepMembers(updated, expected)

    yield* sync({ mode: 'replace', syncToken: 'test-replaced', changes: [first, second, third] })
    const replaced = yield* readSeries
    assert.sameDeepMembers(replaced, expected)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('clears series defaults when a source is disconnected', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const change = occurrence('test-existing')
    yield* repo.upsertGoogleSource(source)
    const sync = Effect.gen(function* () {
      const current = yield* repo.getGoogleSource(source.id)
      yield* repo.applySync(current, {
        mode: 'replace',
        syncToken: 'test-cursor',
        changes: [change],
      })
    })
    yield* sync
    const range = { startAtMs: 0, endAtMs: 300 }
    const events = yield* repo.listEvents(range)
    const existing = yield* Effect.fromOption(Arr.head(events))
    yield* repo.updateEvent(existing.id, {
      ...change.event,
      memberIds: ['test-member'],
      applyMembersToSeries: true,
    })
    yield* repo.disconnectSource(source.id)
    yield* repo.upsertGoogleSource(source)
    yield* sync
    const reconnected = yield* repo.listEvents(range)
    assert.deepEqual(reconnected, [existing])
  }).pipe(Effect.provide(repoLayer))
)

it.effect('commits a sync cursor only with its entire batch and rejects stale updates', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    yield* repo.upsertGoogleSource(source)
    const sources = yield* repo.listSources()
    const initial = yield* Effect.fromOption(Arr.findFirst(sources, ({ id }) => id === source.id))
    const applied = yield* repo.applySync(initial, {
      mode: 'replace',
      syncToken: 'cursor-initial',
      changes: [{ kind: 'upsert', externalId: 'demo-event', event }],
    })
    const stale = yield* repo.applySync(initial, { mode: 'replace', syncToken: 'cursor-stale', changes: [] })
    assert.isTrue(applied)
    assert.isFalse(stale)

    const updatedSources = yield* repo.listSources()
    const current = yield* Effect.fromOption(Arr.findFirst(updatedSources, ({ id }) => id === source.id))
    const range = { startAtMs: 0, endAtMs: 300 }
    const previousEvents = yield* repo.listEvents(range)
    const failure = yield* Effect.flip(
      repo.applySync(current, {
        mode: 'replace',
        syncToken: 'cursor-invalid',
        changes: [{ kind: 'upsert', externalId: 'demo-invalid', event: { ...event, endAtMs: event.startAtMs } }],
      })
    )
    const eventsAfterFailure = yield* repo.listEvents(range)
    const sourcesAfterFailure = yield* repo.listSources()
    assert.instanceOf(failure, CalendarValidationError)
    assert.lengthOf(previousEvents, 1)
    assert.deepStrictEqual(eventsAfterFailure, previousEvents)
    assert.deepStrictEqual(sourcesAfterFailure, updatedSources)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('syncs other active calendars when a source fails', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    yield* repo.upsertGoogleSource({ ...source, id: 'test-revoked', name: 'A revoked source' })
    yield* repo.upsertGoogleSource(source)
    const provider = Layer.succeed(CalendarSyncProvider, {
      pull: ({ id }) =>
        id === source.id
          ? Effect.succeedSome({ mode: 'replace', syncToken: 'test-cursor', changes: [] })
          : Effect.fail(CalendarSyncError.make({ message: 'Revoked credential' })),
    })
    const result = yield* syncCalendars.pipe(Effect.provide(provider))
    assert.deepEqual(result, { syncedSources: 1, skippedSources: 1 })
  }).pipe(Effect.provide(repoLayer))
)

it.effect('skips configured Google sources when the app has no credentials', () =>
  Effect.gen(function* () {
    const repo = yield* CalendarRepo
    yield* repo.upsertGoogleSource(source)
    const stats = yield* syncCalendars
    assert.deepStrictEqual(stats, { syncedSources: 0, skippedSources: 1 })
  }).pipe(Effect.provide([repoLayer, calendarSyncDisabled]))
)
