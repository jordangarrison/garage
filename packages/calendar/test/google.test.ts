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
