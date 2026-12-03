import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import { assert, it } from '@effect/vitest'
import { CalendarEventWrite, DayNoteWrite, demoMembers } from '@garage/calendar'
import { ChecklistWrite } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schema from 'effect/Schema'
import * as Socket from 'effect/socket/Socket'

import { HubChangeEvent, HubEventBus } from '../src/events.js'
import { ExternalFeed } from '../src/feed.js'
import { HubRpcGroup } from '../src/rpc.js'
import { hubTestRoutes } from './fixtures.js'

const makeServer = Effect.fn('hub.test.makeRpcServer')(function* (options?: Parameters<typeof hubTestRoutes>[0]) {
  const host = '127.0.0.1'
  const server = yield* BunHttpServer.make({ hostname: host, port: 0, disablePreemptiveShutdown: true })
  if (Predicate.isTagged(server.address, 'UnixPathAddress')) {
    return yield* Effect.die(new Error('Expected a TCP address'))
  }
  const app = yield* HttpRouter.toHttpEffect(hubTestRoutes(options))
  yield* server.serve(app)
  return {
    socketUrl: `ws://${host}:${server.address.port}/rpc`,
    httpUrl: `http://${host}:${server.address.port}`,
  }
})

const makeSocketClient = Effect.fn('hub.test.makeSocketRpcClient')(function* (url: string) {
  const protocol = yield* RpcClient.layerProtocolSocket().pipe(
    Layer.provide([
      RpcSerialization.layerJson,
      Socket.layerWebSocket(url).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    ]),
    Layer.build
  )
  return yield* RpcClient.make(HubRpcGroup, { flatten: true }).pipe(Effect.provideContext(protocol))
})

const makeHttpClient = Effect.fn('hub.test.makeHttpRpcClient')(function* (url: string) {
  const protocol = yield* RpcClient.layerProtocolHttp({ url: `${url}/rpc/http` }).pipe(
    Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer]),
    Layer.build
  )
  return yield* RpcClient.make(HubRpcGroup, { flatten: true }).pipe(Effect.provideContext(protocol))
})

const exampleEvent = CalendarEventWrite.make({
  title: 'Example event',
  description: '',
  location: '',
  allDay: false,
  startAtMs: 100,
  endAtMs: 200,
  memberIds: [],
})

it.effect('shares calendar, checklist, and bootstrap data across the WebSocket and HTTP RPC edges', () =>
  Effect.gen(function* () {
    const { socketUrl, httpUrl } = yield* makeServer()
    const socket = yield* makeSocketClient(socketUrl)
    const http = yield* makeHttpClient(httpUrl)

    const bootstrap = yield* socket('hub.bootstrap', undefined)
    assert.deepEqual(bootstrap, { members: demoMembers, demoMode: true, feeds: [] })

    const event = yield* socket('calendar.createEvent', exampleEvent)
    const events = yield* http('calendar.listEvents', { startAtMs: 0, endAtMs: 300 })
    assert.deepEqual(events, [event])

    const [checklist] = yield* socket('checklists.list', undefined)
    const savedChecklist = yield* Effect.fromNullishOr(checklist)
    const item = yield* Effect.fromNullishOr(savedChecklist.items[0])
    const check = { itemId: item.id, dateIso: '2024-02-26', checked: true }
    const savedCheck = yield* http('checklists.toggleCheck', { id: savedChecklist.id, ...check })
    assert.include(savedCheck, { ...check, checklistId: savedChecklist.id })
    const week = yield* socket('checklists.getWeek', { id: savedChecklist.id, weekStartIso: check.dateIso })
    assert.deepEqual(week.checks, [savedCheck])
  })
)

it.effect('bootstraps the configured feed and excludes demo data outside demo mode', () =>
  Effect.gen(function* () {
    const feeds = [{ id: 'item-1', title: 'Example item', url: 'https://example.com/item' }]
    const { httpUrl } = yield* makeServer({
      demoMode: false,
      feed: Layer.succeed(ExternalFeed, { listItems: Effect.succeed(feeds) }),
    })
    const rpc = yield* makeHttpClient(httpUrl)
    const metadata = yield* rpc('hub.bootstrap', undefined)
    assert.deepStrictEqual(metadata, { members: [], demoMode: false, feeds })
    const checklists = yield* rpc('checklists.list', undefined)
    assert.deepStrictEqual(checklists, [])
    const events = yield* rpc('calendar.listEvents', { startAtMs: 0, endAtMs: 8_640_000_000_000_000 })
    assert.deepStrictEqual(events, [])
  })
)

it.effect('loads seeded events and supports event CRUD, day notes, sources, and sync over RPC', () =>
  Effect.gen(function* () {
    const { httpUrl } = yield* makeServer()
    const rpc = yield* makeHttpClient(httpUrl)
    const seeded = yield* rpc('calendar.listEvents', { startAtMs: 0, endAtMs: 8_640_000_000_000_000 })
    assert.deepStrictEqual(
      Arr.map(seeded, ({ id }) => id),
      ['demo-breakfast', 'demo-library', 'demo-game']
    )
    const event = yield* rpc('calendar.createEvent', exampleEvent)
    const update = { ...exampleEvent, title: 'Updated example' }
    const saved = yield* rpc('calendar.updateEvent', { id: event.id, event: update })
    assert.include(saved, { id: event.id, title: update.title })
    const loaded = yield* rpc('calendar.getEvent', { id: event.id })
    assert.deepStrictEqual(loaded, saved)
    yield* rpc('calendar.deleteEvent', { id: event.id })
    const failure = yield* rpc('calendar.getEvent', { id: event.id }).pipe(Effect.flip)
    assert.strictEqual(failure._tag, 'CalendarNotFoundError')

    const dateIso = '2025-01-02'
    const note = DayNoteWrite.make({
      text: 'Example note',
      strokes: [
        [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        [{ x: 0, y: 0 }],
      ],
    })
    const empty = yield* rpc('calendar.getDayNote', { dateIso })
    assert.isNull(empty)
    const savedNote = yield* rpc('calendar.upsertDayNote', { dateIso, note })
    assert.deepStrictEqual(savedNote.strokes, note.strokes)
    const loadedNote = yield* rpc('calendar.getDayNote', { dateIso })
    assert.deepStrictEqual(loadedNote, savedNote)

    const sources = yield* rpc('calendar.listSources', undefined)
    assert.deepStrictEqual(
      Arr.map(sources, ({ id }) => id),
      ['local']
    )
    const sync = yield* rpc('calendar.triggerSync', undefined)
    assert.deepStrictEqual(sync, { syncedSources: 0, skippedSources: 0 })
  })
)

it.effect('creates, edits, and deletes a checklist over RPC', () =>
  Effect.gen(function* () {
    const { httpUrl } = yield* makeServer({ demoMode: false })
    const rpc = yield* makeHttpClient(httpUrl)
    const draft = ChecklistWrite.make({
      title: 'Daily Tasks',
      subtitle: '',
      schedule: 'daily',
      pinnedToBoard: true,
      items: ['Sort supplies'],
    })
    const saved = yield* rpc('checklists.create', draft)
    assert.strictEqual(saved.title, draft.title)
    const edited = yield* rpc('checklists.update', { id: saved.id, checklist: { ...draft, title: 'Daily Reset' } })
    assert.strictEqual(edited.title, 'Daily Reset')
    assert.deepStrictEqual(edited.items, saved.items)
    const all = yield* rpc('checklists.list', undefined)
    assert.deepStrictEqual(all, [edited])
    yield* rpc('checklists.delete', { id: edited.id })
    const remaining = yield* rpc('checklists.list', undefined)
    assert.deepStrictEqual(remaining, [])
  })
)

it.effect('rejects browser RPC requests from a different host', () =>
  Effect.gen(function* () {
    const { httpUrl } = yield* makeServer()
    const headers = { Origin: 'https://example.com' }
    const webSocket = yield* HttpClient.get(`${httpUrl}/rpc`, { headers })
    const http = yield* HttpClient.post(`${httpUrl}/rpc/http`, { headers })
    assert.strictEqual(webSocket.status, 403)
    assert.strictEqual(http.status, 403)
  }).pipe(Effect.provide(FetchHttpClient.layer))
)

it.effect('broadcasts successful RPC mutations to both connected WebSocket subscribers', () =>
  Effect.gen(function* () {
    const subscribed = yield* Queue.bounded<void>(2)
    // Observe acquisition of the real PubSub subscription before issuing any writes.
    const events = Layer.effect(
      HubEventBus,
      Effect.map(HubEventBus, (bus) => ({
        ...bus,
        subscribe: bus.subscribe.pipe(Effect.tap(() => Queue.offer(subscribed, undefined))),
      }))
    ).pipe(Layer.provide(HubEventBus.layer))
    const { socketUrl, httpUrl } = yield* makeServer({ events })
    const first = yield* makeSocketClient(socketUrl)
    const second = yield* makeSocketClient(socketUrl)
    const firstUpdates = yield* first('hub.subscribeUpdates', undefined, { asQueue: true })
    const secondUpdates = yield* second('hub.subscribeUpdates', undefined, { asQueue: true })
    yield* Queue.takeN(subscribed, 2)

    const failure = yield* first('calendar.deleteEvent', { id: 'missing-event' }).pipe(Effect.flip)
    assert.strictEqual(failure._tag, 'CalendarNotFoundError')

    const [checklist] = yield* first('checklists.list', undefined)
    const savedChecklist = yield* Effect.fromNullishOr(checklist)
    const item = yield* Effect.fromNullishOr(savedChecklist.items[0])
    yield* first('checklists.toggleCheck', {
      id: savedChecklist.id,
      itemId: item.id,
      dateIso: '2024-02-26',
      checked: true,
    })
    const checkUpdate = yield* Queue.take(firstUpdates)
    assert.strictEqual(checkUpdate.scope, 'checklists')
    assert.isTrue(Schema.is(HubChangeEvent)(checkUpdate))
    const secondCheckUpdate = yield* Queue.take(secondUpdates)
    assert.deepEqual(secondCheckUpdate, checkUpdate)

    const http = yield* makeHttpClient(httpUrl)
    yield* http('calendar.createEvent', exampleEvent)
    yield* http('calendar.upsertDayNote', { dateIso: '2024-02-26', note: { text: 'Example note', strokes: [] } })
    const updates = yield* Queue.takeN(firstUpdates, 2)
    assert.deepStrictEqual(
      Arr.map(updates, ({ scope }) => scope),
      ['calendar', 'dayNote']
    )
    const otherUpdates = yield* Queue.takeN(secondUpdates, 2)
    assert.deepStrictEqual(otherUpdates, updates)
  })
)
