import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import { assert, it } from '@effect/vitest'
import { CalendarEventWrite, demoMembers } from '@garage/calendar'
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schema from 'effect/Schema'
import * as Socket from 'effect/socket/Socket'

import { HubEventBus } from '../src/events.js'
import { HubChangeEvent, HubRpcGroup } from '../src/rpc.js'
import { hubTestRoutes } from './fixtures.js'

const makeServer = Effect.fn('hub.test.makeRpcServer')(function* (events = HubEventBus.layer) {
  const host = '127.0.0.1'
  const server = yield* BunHttpServer.make({ hostname: host, port: 0, disablePreemptiveShutdown: true })
  if (Predicate.isTagged(server.address, 'UnixPathAddress')) {
    return yield* Effect.die(new Error('Expected a TCP address'))
  }
  const app = yield* HttpRouter.toHttpEffect(hubTestRoutes({ events }))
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

const exampleEvent: CalendarEventWrite = {
  title: 'Example event',
  description: '',
  location: '',
  allDay: false,
  startAtMs: 100,
  endAtMs: 200,
  memberIds: [],
}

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

it.effect('broadcasts successful RPC and REST mutations to both connected WebSocket subscribers', () =>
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
    const { socketUrl, httpUrl } = yield* makeServer(events)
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

    const request = yield* HttpClientRequest.post(`${httpUrl}/api/calendar/events`).pipe(
      HttpClientRequest.schemaBodyJson(CalendarEventWrite)(exampleEvent)
    )
    const response = yield* HttpClient.execute(request).pipe(Effect.provide(FetchHttpClient.layer))
    assert.strictEqual(response.status, 201)
    const calendarUpdate = yield* Queue.take(firstUpdates)
    assert.strictEqual(calendarUpdate.scope, 'calendar')
    const secondCalendarUpdate = yield* Queue.take(secondUpdates)
    assert.deepEqual(secondCalendarUpdate, calendarUpdate)
  })
)
