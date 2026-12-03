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
  Checklist,
  ChecklistApiGroup,
  ChecklistCheck,
  checklistHandlers,
  ChecklistNotFoundError,
  ChecklistWeekResponse,
  ChecklistWrite,
  ListChecklistsResponse,
  ToggleCheckWrite,
} from '../src/index.js'
import { checklist, repoLayer } from './fixtures.js'

const api = HttpApi.make('checklists-test').add(ChecklistApiGroup)
const fileSystemLayer = FileSystem.layerNoop({})
const appLayer = HttpApiBuilder.layer(api).pipe(
  Layer.provide([
    checklistHandlers(api).pipe(Layer.provide(repoLayer)),
    HttpPlatform.layer.pipe(Layer.provide(fileSystemLayer)),
    fileSystemLayer,
    // @effect-diagnostics-next-line unstableApiUsage:off -- HttpApiBuilder requires Etag even for an all-JSON router.
    Etag.layer,
    Path.layer,
  ])
)

const base = 'http://localhost/api/checklists'
const headers = { 'Content-Type': 'application/json' }

const readJson = <A>(response: Response, schema: Schema.Codec<A, unknown>) =>
  Effect.promise(() => response.json()).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))

it.effect('serves checklist CRUD and week checks through the API contract', () =>
  Effect.gen(function* () {
    const { handler } = yield* Effect.acquireRelease(
      Effect.sync(() => HttpRouter.toWebHandler(appLayer, { disableLogger: true })),
      ({ dispose }) => Effect.promise(dispose)
    )
    const send = (url: string, init?: RequestInit) => Effect.promise(() => handler(new Request(url, init)))
    const body = yield* Schema.encodeEffect(Schema.fromJsonString(ChecklistWrite))(checklist)
    const created = yield* send(base, { method: 'POST', headers, body })
    assert.strictEqual(created.status, 201)
    const saved = yield* readJson(created, Checklist)

    const listed = yield* send(base)
    assert.strictEqual(listed.status, 200)
    const checklists = yield* readJson(listed, ListChecklistsResponse)
    assert.deepStrictEqual(checklists, [saved])

    const path = `${base}/${saved.id}`
    const changes = { ...checklist, title: 'Daily Tasks' }
    const update = yield* Schema.encodeEffect(Schema.fromJsonString(ChecklistWrite))(changes)
    const updated = yield* send(path, { method: 'PUT', headers, body: update })
    assert.strictEqual(updated.status, 200)
    const current = yield* readJson(updated, Checklist)
    assert.strictEqual(current.title, changes.title)
    assert.deepStrictEqual(current.items, saved.items)

    const item = yield* Effect.fromNullishOr(current.items[0])
    const dateIso = '2024-02-26'
    const toggle = { itemId: item.id, dateIso, checked: true }
    const checkBody = yield* Schema.encodeEffect(Schema.fromJsonString(ToggleCheckWrite))(toggle)
    const checked = yield* send(`${path}/checks`, { method: 'PUT', headers, body: checkBody })
    assert.strictEqual(checked.status, 200)
    const check = yield* readJson(checked, ChecklistCheck)
    assert.include(check, { ...toggle, checklistId: saved.id })

    const weekPath = `${path}/week?weekStartIso=${dateIso}`
    const week = yield* send(weekPath)
    assert.strictEqual(week.status, 200)
    const weekData = yield* readJson(week, ChecklistWeekResponse)
    assert.deepStrictEqual(weekData, {
      checklistId: saved.id,
      weekStartIso: dateIso,
      checks: [check],
    })

    const invalidWeek = yield* send(`${path}/week?weekStartIso=2024-02-27`)
    assert.strictEqual(invalidWeek.status, 400)
    const removed = yield* send(path, { method: 'DELETE' })
    assert.strictEqual(removed.status, 204)
    const missing = yield* send(weekPath)
    assert.strictEqual(missing.status, 404)
    const failure = yield* readJson(missing, ChecklistNotFoundError)
    assert.strictEqual(failure._tag, 'ChecklistNotFoundError')
  })
)
