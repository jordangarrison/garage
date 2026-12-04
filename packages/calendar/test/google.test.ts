import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'

import { CalendarSyncError, CalendarSyncProvider, googleCalendarAccessTokenLayer } from '../src/index.js'
import type { CalendarSource } from '../src/index.js'
import { repoLayer, source } from './fixtures.js'

const configured = {
  ...source,
  provider: 'google',
  syncToken: 'cursor-expired',
  lastSyncAt: null,
  ownerMemberId: null,
  colorToken: 'ochre',
} satisfies CalendarSource

const fakeHttp = HttpClient.make((request, url) =>
  Effect.sync(() => {
    assert.strictEqual(url.pathname, '/calendar/v3/calendars/demo-calendar/events')
    assert.strictEqual(request.headers.authorization, 'Bearer sample-access-token')
    assert.strictEqual(url.searchParams.get('singleEvents'), 'true')
    const cursor = url.searchParams.get('syncToken')
    if (cursor === 'cursor-expired') {
      return HttpClientResponse.fromWeb(
        request,
        Response.json({ error: { code: 410, message: 'Expired' } }, { status: 410 })
      )
    }
    if (cursor === 'cursor-current') {
      return HttpClientResponse.fromWeb(
        request,
        Response.json({ items: [{ id: 'demo-timed', status: 'cancelled' }], nextSyncToken: 'cursor-next' })
      )
    }
    if (cursor === 'cursor-incomplete') {
      return HttpClientResponse.fromWeb(request, Response.json({ items: [] }))
    }
    assert.isNull(cursor)
    if (url.searchParams.get('pageToken') === 'demo-page') {
      return HttpClientResponse.fromWeb(
        request,
        Response.json({
          items: [{ id: 'demo-all-day', start: { date: '2025-01-02' }, end: { date: '2025-01-03' } }],
          nextSyncToken: 'cursor-current',
        })
      )
    }
    return HttpClientResponse.fromWeb(
      request,
      Response.json({
        items: [
          {
            id: 'demo-timed',
            recurringEventId: 'demo-series',
            summary: 'Family brunch',
            start: { dateTime: '2025-01-02T12:00:00+01:00' },
            end: { dateTime: '2025-01-02T13:00:00+01:00' },
          },
        ],
        nextPageToken: 'demo-page',
      })
    )
  })
)

const googleLayer = CalendarSyncProvider.layer.pipe(
  Layer.provide([
    repoLayer,
    Layer.succeed(HttpClient.HttpClient, fakeHttp),
    googleCalendarAccessTokenLayer({ accessToken: Redacted.make('sample-access-token') }),
  ])
)

it.effect('restarts after a 410, reads all pages, and keeps the final cursor', () =>
  Effect.gen(function* () {
    const google = yield* CalendarSyncProvider
    const replacement = yield* google.pull(configured)
    assert.deepStrictEqual(
      replacement,
      Option.some({
        mode: 'replace',
        syncToken: 'cursor-current',
        changes: [
          {
            kind: 'upsert',
            externalId: 'demo-timed',
            recurringEventId: 'demo-series',
            event: {
              title: 'Family brunch',
              startAtMs: 1_735_815_600_000,
              endAtMs: 1_735_819_200_000,
              allDay: false,
              description: '',
              location: '',
              memberIds: [],
            },
          },
          {
            kind: 'upsert',
            externalId: 'demo-all-day',
            recurringEventId: null,
            event: {
              title: 'Untitled event',
              startAtMs: 1_735_776_000_000,
              endAtMs: 1_735_862_400_000,
              allDay: true,
              description: '',
              location: '',
              memberIds: [],
            },
          },
        ],
      })
    )
  }).pipe(Effect.provide(googleLayer))
)

it.effect('pulls cancellations incrementally and rejects an incomplete batch', () =>
  Effect.gen(function* () {
    const google = yield* CalendarSyncProvider
    const delta = yield* google.pull({ ...configured, syncToken: 'cursor-current' })
    const failure = yield* Effect.flip(google.pull({ ...configured, syncToken: 'cursor-incomplete' }))
    assert.deepStrictEqual(
      delta,
      Option.some({
        mode: 'incremental',
        syncToken: 'cursor-next',
        changes: [{ kind: 'delete', externalId: 'demo-timed' }],
      })
    )
    assert.instanceOf(failure, CalendarSyncError)
  }).pipe(Effect.provide(googleLayer))
)

const shapeSource = { ...configured, syncToken: null } satisfies CalendarSource

const shapeLayer = (body: unknown) => {
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      assert.strictEqual(url.pathname, '/calendar/v3/calendars/demo-calendar/events')
      assert.strictEqual(request.headers.authorization, 'Bearer sample-access-token')
      assert.isNull(url.searchParams.get('syncToken'))
      return HttpClientResponse.fromWeb(request, Response.json(body))
    })
  )
  return CalendarSyncProvider.layer.pipe(
    Layer.provide([
      repoLayer,
      Layer.succeed(HttpClient.HttpClient, http),
      googleCalendarAccessTokenLayer({ accessToken: Redacted.make('sample-access-token') }),
    ])
  )
}

const pullShapes = (body: unknown) =>
  Effect.gen(function* () {
    const google = yield* CalendarSyncProvider
    return yield* google.pull(shapeSource)
  }).pipe(Effect.provide(shapeLayer(body)))

const finishedPage = (items: ReadonlyArray<unknown>) => ({
  items,
  nextSyncToken: 'cursor-shapes',
})

it.effect('normalizes a zero-duration timed event to one minute', () =>
  Effect.gen(function* () {
    const startAtMs = Date.parse('2025-01-02T12:00:00Z')
    const batch = yield* pullShapes(
      finishedPage([
        {
          id: 'demo-zero',
          summary: 'Check in',
          start: { dateTime: '2025-01-02T12:00:00Z' },
          end: { dateTime: '2025-01-02T12:00:00Z' },
        },
      ])
    )
    assert.deepStrictEqual(
      batch,
      Option.some({
        mode: 'replace',
        syncToken: 'cursor-shapes',
        changes: [
          {
            kind: 'upsert',
            externalId: 'demo-zero',
            recurringEventId: null,
            event: {
              title: 'Check in',
              startAtMs,
              endAtMs: startAtMs + 60_000,
              allDay: false,
              description: '',
              location: '',
              memberIds: [],
            },
          },
        ],
      })
    )
  })
)

it.effect('normalizes a same-day all-day event to one day', () =>
  Effect.gen(function* () {
    const startAtMs = Date.parse('2025-01-02T00:00:00Z')
    const batch = yield* pullShapes(
      finishedPage([
        {
          id: 'demo-milestone',
          summary: 'Milestone',
          start: { date: '2025-01-02' },
          end: { date: '2025-01-02' },
        },
      ])
    )
    assert.deepStrictEqual(
      batch,
      Option.some({
        mode: 'replace',
        syncToken: 'cursor-shapes',
        changes: [
          {
            kind: 'upsert',
            externalId: 'demo-milestone',
            recurringEventId: null,
            event: {
              title: 'Milestone',
              startAtMs,
              endAtMs: startAtMs + 86_400_000,
              allDay: true,
              description: '',
              location: '',
              memberIds: [],
            },
          },
        ],
      })
    )
  })
)

it.effect('defaults null summary, description, and location', () =>
  Effect.gen(function* () {
    const startAtMs = Date.parse('2025-01-02T12:00:00Z')
    const batch = yield* pullShapes({
      items: [
        {
          id: 'demo-nulls',
          status: null,
          summary: null,
          description: null,
          location: null,
          start: { date: null, dateTime: '2025-01-02T12:00:00Z' },
          end: { date: null, dateTime: '2025-01-02T13:00:00Z' },
        },
      ],
      nextPageToken: null,
      nextSyncToken: 'cursor-shapes',
    })
    assert.deepStrictEqual(
      batch,
      Option.some({
        mode: 'replace',
        syncToken: 'cursor-shapes',
        changes: [
          {
            kind: 'upsert',
            externalId: 'demo-nulls',
            recurringEventId: null,
            event: {
              title: 'Untitled event',
              startAtMs,
              endAtMs: startAtMs + 3_600_000,
              allDay: false,
              description: '',
              location: '',
              memberIds: [],
            },
          },
        ],
      })
    )
  })
)

it.effect('skips a stub event that has no start or end without failing sibling events', () =>
  Effect.gen(function* () {
    const startAtMs = Date.parse('2025-01-02T15:00:00Z')
    const batch = yield* pullShapes(
      finishedPage([
        { id: 'demo-stub', summary: 'Private hold' },
        { id: 'demo-null-time', summary: 'Null hold', start: null, end: null },
        {
          id: 'demo-ok',
          summary: 'School pickup',
          start: { dateTime: '2025-01-02T15:00:00Z' },
          end: { dateTime: '2025-01-02T15:30:00Z' },
        },
      ])
    )
    assert.deepStrictEqual(
      batch,
      Option.some({
        mode: 'replace',
        syncToken: 'cursor-shapes',
        changes: [
          {
            kind: 'upsert',
            externalId: 'demo-ok',
            recurringEventId: null,
            event: {
              title: 'School pickup',
              startAtMs,
              endAtMs: startAtMs + 1_800_000,
              allDay: false,
              description: '',
              location: '',
              memberIds: [],
            },
          },
        ],
      })
    )
  })
)
