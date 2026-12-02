import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'
import * as Etag from 'effect/http/Etag'
import * as HttpPlatform from 'effect/http/HttpPlatform'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Schema from 'effect/Schema'

import {
  CalendarApiGroup,
  calendarHandlers,
  CalendarEventWrite,
  calendarSyncDisabled,
  ListEventsResponse,
} from '../src/index.js'
import { event, repoLayer } from './fixtures.js'

const api = HttpApi.make('calendar-test').add(CalendarApiGroup)
const fileSystemLayer = FileSystem.layerNoop({})
const appLayer = HttpApiBuilder.layer(api).pipe(
  Layer.provide([
    calendarHandlers(api).pipe(Layer.provide([repoLayer, calendarSyncDisabled])),
    HttpPlatform.layer.pipe(Layer.provide(fileSystemLayer)),
    fileSystemLayer,
    // @effect-diagnostics-next-line unstableApiUsage:off -- HttpApiBuilder requires Etag even for an all-JSON router.
    Etag.layer,
    Path.layer,
  ])
)

it.effect('shares JSON handlers and HTTP statuses with the calendar API contract', () =>
  Effect.gen(function* () {
    const { handler } = yield* Effect.acquireRelease(
      Effect.sync(() => HttpRouter.toWebHandler(appLayer, { disableLogger: true })),
      ({ dispose }) => Effect.promise(dispose)
    )
    const send = (request: Request) => Effect.promise(() => handler(request))
    const base = 'http://localhost/api/calendar'
    const body = yield* Schema.encodeEffect(Schema.fromJsonString(CalendarEventWrite))(event)
    const created = yield* send(
      new Request(`${base}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      })
    )
    assert.strictEqual(created.status, 201)

    const overlap = yield* send(new Request(`${base}/events?startAtMs=150&endAtMs=250`))
    assert.strictEqual(overlap.status, 200)
    const json = yield* Effect.promise(() => overlap.text())
    const events = yield* Schema.decodeEffect(Schema.fromJsonString(ListEventsResponse))(json)
    assert.lengthOf(events, 1)
    const [current] = events
    assert.strictEqual(current?.title, event.title)

    const note = yield* send(new Request(`${base}/day-notes/2025-01-02`))
    const noteBody = yield* Effect.promise(() => note.text())
    assert.strictEqual(note.status, 200)
    assert.strictEqual(noteBody, 'null')

    const removed = yield* send(new Request(`${base}/events/${current?.id ?? 'missing'}`, { method: 'DELETE' }))
    assert.strictEqual(removed.status, 204)
    const missing = yield* send(new Request(`${base}/events/${current?.id ?? 'missing'}`))
    assert.strictEqual(missing.status, 404)
  })
)
