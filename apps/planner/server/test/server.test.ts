import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import {
  CalendarRepo,
  CalendarRpcGroup,
  calendarRpcHandlersLayer,
  calendarSyncDisabled,
  seedDemoCalendar,
} from '@garage/calendar'
import { PlannerDocBlock, PlannerRepo, demoPlannerSnapshot, seedDemoPlanner } from '@garage/planner'
import { SuiteSettingsRpcGroup, defaultSuiteThemeSettings } from '@garage/theme/contracts'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientError from 'effect/http/HttpClientError'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Socket from 'effect/socket/Socket'

import { PlannerHealth } from '../src/api.js'
import { CalendarEventReader } from '../src/calendar-reader.js'
import { PlannerEventBus } from '../src/events.js'
import { PlannerServerRpcGroup } from '../src/rpc.js'
import { buildPlannerRouter } from '../src/server.js'

const makeServer = Effect.fn('planner.test.makeServer')(function* (
  webDist: Option.Option<string> = Option.none(),
  events: Layer.Layer<PlannerEventBus> = PlannerEventBus.layer,
  calendar?: Layer.Layer<CalendarEventReader>
) {
  const host = '127.0.0.1'
  const server = yield* BunHttpServer.make({ hostname: host, port: 0, disablePreemptiveShutdown: true })
  if (Predicate.isTagged(server.address, 'UnixPathAddress')) {
    return yield* Effect.die(new Error('Expected a TCP address'))
  }
  const sqlite = SqliteClient.layer({ filename: ':memory:' })
  const planner = Layer.effectDiscard(seedDemoPlanner()).pipe(Layer.provideMerge(PlannerRepo.layer))
  const localCalendar = CalendarEventReader.fromLocalRepo.pipe(
    Layer.provide(Layer.effectDiscard(seedDemoCalendar()).pipe(Layer.provideMerge(CalendarRepo.layer)))
  )
  const storage = Layer.merge(planner, calendar ?? localCalendar).pipe(
    Layer.provide([sqlite, SecureRandom.layerWebCrypto])
  )
  const routes = buildPlannerRouter({ demoMode: true, webDist }).pipe(
    Layer.provide([storage, events, BunHttpServer.layerHttpServices])
  )
  const app = yield* HttpRouter.toHttpEffect(routes)
  yield* server.serve(app)
  return {
    httpUrl: `http://${host}:${server.address.port}`,
    socketUrl: `ws://${host}:${server.address.port}/rpc`,
  }
})

const makeHttpRpcClient = Effect.fn('planner.test.makeHttpRpcClient')(function* (url: string) {
  const protocol = yield* RpcClient.layerProtocolHttp({ url: `${url}/rpc/http` }).pipe(
    Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer]),
    Layer.build
  )
  return yield* RpcClient.make(PlannerServerRpcGroup, { flatten: true }).pipe(Effect.provideContext(protocol))
})

const makeSocketRpcClient = Effect.fn('planner.test.makeSocketRpcClient')(function* (url: string) {
  const protocol = yield* RpcClient.layerProtocolSocket().pipe(
    Layer.provide([
      RpcSerialization.layerJson,
      Socket.layerWebSocket(url).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    ]),
    Layer.build
  )
  return yield* RpcClient.make(PlannerServerRpcGroup, { flatten: true }).pipe(Effect.provideContext(protocol))
})

it.effect('reports healthy in demo mode', () =>
  Effect.gen(function* () {
    const { httpUrl } = yield* makeServer()
    const health = yield* HttpClient.get(`${httpUrl}/api/planner/health`)
    assert.strictEqual(health.status, 200)
    const status = yield* HttpClientResponse.schemaBodyJson(PlannerHealth)(health)
    assert.deepStrictEqual(status, { ok: true, demoMode: true })
  }).pipe(Effect.provide(FetchHttpClient.layer))
)

it.effect('loads seeded planner data, upcoming calendar events, and live pockets over HTTP RPC', () =>
  Effect.gen(function* () {
    const { httpUrl } = yield* makeServer()
    const rpc = yield* makeHttpRpcClient(httpUrl)
    const snapshot = yield* rpc('planner.getSnapshot', undefined)
    const suite = yield* rpc('planner.suiteSettings', undefined)
    assert.isTrue(Option.isNone(suite))
    assert.lengthOf(snapshot.projects, 4)
    assert.lengthOf(snapshot.docs, 6)
    assert.include(
      Arr.map(snapshot.calendarEvents, ({ title }) => title),
      'Library visit'
    )
    assert.isNotEmpty(snapshot.pockets)
    assert.isTrue(Arr.every(snapshot.pockets, ({ source }) => source === 'calendar'))
    assert.deepStrictEqual(snapshot.money, demoPlannerSnapshot.money)
  })
)

it.effect('reads a remote Calendar RPC backend and uses its events to compute live pockets', () =>
  Effect.gen(function* () {
    const calendar = yield* Layer.build(
      CalendarRepo.layer.pipe(
        Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto])
      )
    )
    const nowMs = yield* Clock.currentTimeMillis
    const { id, title, startAtMs, endAtMs, allDay } = yield* Effect.gen(function* () {
      const repo = yield* CalendarRepo
      return yield* repo.createEvent({
        title: 'Remote appointment',
        description: '',
        location: '',
        startAtMs: nowMs,
        endAtMs: nowMs + 36 * 60 * 60 * 1000,
        allDay: false,
        memberIds: [],
      })
    }).pipe(Effect.provideContext(calendar))

    const settings = {
      ...defaultSuiteThemeSettings,
      timezone: 'America/Chicago',
      themePreset: 'sage' as const,
      members: [{ id: 'test-member', displayName: 'Sample Member', colorToken: 'green' }],
    }
    const routes = RpcServer.layerHttp({
      group: CalendarRpcGroup.merge(SuiteSettingsRpcGroup),
      path: '/calendar/rpc/http',
      protocol: 'http',
    }).pipe(
      Layer.provide([
        RpcSerialization.layerNdjson,
        SuiteSettingsRpcGroup.toLayer({ 'garage.suiteSettings': () => Effect.succeed(settings) }),
        calendarRpcHandlersLayer(() => Effect.void).pipe(
          Layer.provide([Layer.succeedContext(calendar), calendarSyncDisabled])
        ),
      ])
    )
    const { handler } = yield* Effect.acquireRelease(
      Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
      ({ dispose }) => Effect.promise(dispose)
    )
    const http = HttpClient.make((request) =>
      HttpClientRequest.toWeb(request).pipe(
        Effect.orDie,
        Effect.flatMap((webRequest) => Effect.promise(() => handler(webRequest))),
        Effect.map((response) => HttpClientResponse.fromWeb(request, response))
      )
    )
    const reader = CalendarEventReader.fromRpcUrl(new URL('https://calendar.example.test/calendar/')).pipe(
      Layer.provide(Layer.succeed(HttpClient.HttpClient, http))
    )
    const { httpUrl } = yield* makeServer(Option.none(), PlannerEventBus.layer, reader)
    const rpc = yield* makeHttpRpcClient(httpUrl)
    const snapshot = yield* rpc('planner.getSnapshot', undefined)

    const suite = yield* rpc('planner.suiteSettings', undefined)
    assert.deepStrictEqual(suite, Option.some(settings))
    assert.deepStrictEqual(snapshot.calendarEvents, [{ id, title, startMs: startAtMs, endMs: endAtMs, allDay }])
    assert.isNotEmpty(snapshot.pockets)
    assert.isTrue(
      Arr.every(
        snapshot.pockets,
        ({ source, startMs }) => source === 'calendar' && startMs !== undefined && startMs >= endAtMs
      )
    )
  })
)

it.effect('keeps stored pockets when the Calendar RPC backend is unavailable', () =>
  Effect.gen(function* () {
    const http = HttpClient.make((request) =>
      Effect.fail(
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request, description: 'Calendar offline' }),
        })
      )
    )
    const reader = CalendarEventReader.fromRpcUrl(new URL('https://calendar.example.test')).pipe(
      Layer.provide(Layer.succeed(HttpClient.HttpClient, http))
    )
    const { httpUrl } = yield* makeServer(Option.none(), PlannerEventBus.layer, reader)
    const rpc = yield* makeHttpRpcClient(httpUrl)
    const snapshot = yield* rpc('planner.getSnapshot', undefined)

    const suite = yield* rpc('planner.suiteSettings', undefined)
    assert.isTrue(Option.isNone(suite))
    assert.isEmpty(snapshot.calendarEvents)
    assert.deepStrictEqual(snapshot.pockets, demoPlannerSnapshot.pockets)
  })
)

const makeSubscribedHttpRpcClient = Effect.fn('planner.test.makeSubscribedHttpRpcClient')(function* () {
  const ready = yield* Queue.bounded<void>(1)
  // Observe subscription acquisition so the writes cannot race the stream setup.
  const events = Layer.effect(
    PlannerEventBus,
    Effect.map(PlannerEventBus, (bus) => ({
      ...bus,
      subscribe: bus.subscribe.pipe(Effect.tap(() => Queue.offer(ready, undefined))),
    }))
  ).pipe(Layer.provide(PlannerEventBus.layer))
  const { httpUrl, socketUrl } = yield* makeServer(Option.none(), events)
  const rpc = yield* makeHttpRpcClient(httpUrl)
  const socket = yield* makeSocketRpcClient(socketUrl)
  const updates = yield* socket('planner.subscribe', undefined, { asQueue: true })
  yield* Queue.take(ready)
  const expectChange = Queue.take(updates).pipe(
    Effect.tap((change) => Effect.sync(() => assert.deepStrictEqual(change, { scope: 'planner' })))
  )
  return { rpc, updates, expectChange }
})

it.effect('persists HTTP RPC mutations and publishes each change over WebSocket', () =>
  Effect.gen(function* () {
    const { rpc, updates } = yield* makeSubscribedHttpRpcClient()
    const toggled = yield* rpc('planner.toggleTask', { taskId: 'g2c' })
    assert.deepStrictEqual(toggled, { taskId: 'g2c', done: true })
    const captured = yield* rpc('planner.quickCapture', { projectId: 'garden', title: '  Buy a hose  ' })
    assert.strictEqual(captured.title, 'Buy a hose')
    const leverage = yield* rpc('planner.setLeverage', { spread: true })
    assert.deepStrictEqual(leverage, { leverageSpread: true })
    const copy = yield* rpc('planner.duplicateProject', { projectId: 'garden', name: 'Back garden' })
    assert.strictEqual(copy.name, 'Back garden')

    const snapshot = yield* rpc('planner.getSnapshot', undefined)
    assert.lengthOf(snapshot.projects, 5)
    const garden = yield* Effect.fromOption(Arr.findFirst(snapshot.projects, (project) => project.id === 'garden'))
    const bed = yield* Effect.fromOption(Arr.findFirst(garden.pieces, (piece) => piece.id === 'g2'))
    const task = yield* Effect.fromOption(Arr.findFirst(bed.tasks, ({ id }) => id === 'g2c'))
    assert.isTrue(task.done)
    const savedPiece = yield* Effect.fromOption(Arr.findFirst(garden.pieces, ({ id }) => id === captured.id))
    assert.deepStrictEqual(savedPiece, captured)
    assert.deepStrictEqual(snapshot.money, { ...demoPlannerSnapshot.money, leverageSpread: true })
    assert.notStrictEqual(copy.id, garden.id)
    const savedProject = yield* Effect.fromOption(Arr.findFirst(snapshot.projects, ({ id }) => id === copy.id))
    assert.deepStrictEqual(savedProject, copy)
    const changes = yield* Queue.takeN(updates, 4)
    assert.deepStrictEqual(changes, [
      { scope: 'planner' },
      { scope: 'planner' },
      { scope: 'planner' },
      { scope: 'planner' },
    ])
  })
)

it.effect('persists task and piece edits over HTTP RPC and notifies WebSocket subscribers', () =>
  Effect.gen(function* () {
    const { rpc, expectChange } = yield* makeSubscribedHttpRpcClient()
    const pieceId = 'g2'
    const readPiece = Effect.gen(function* () {
      const snapshot = yield* rpc('planner.getSnapshot', undefined)
      const garden = yield* Effect.fromOption(Arr.findFirst(snapshot.projects, ({ id }) => id === 'garden'))
      return yield* Effect.fromOption(Arr.findFirst(garden.pieces, ({ id }) => id === pieceId))
    })

    const task = yield* rpc('planner.addTask', { pieceId, label: 'Buy seedlings' })
    yield* expectChange
    const added = yield* readPiece
    assert.deepInclude(added.tasks, { ...task, pieceId, label: 'Buy seedlings', done: false })

    yield* rpc('planner.updateTask', { taskId: task.id, label: 'Start seedlings', done: true })
    yield* expectChange
    const updated = yield* readPiece
    assert.deepInclude(updated.tasks, { ...task, label: 'Start seedlings', done: true })

    yield* rpc('planner.deleteTask', { taskId: task.id })
    yield* expectChange
    const afterDelete = yield* readPiece
    assert.isFalse(Arr.some(afterDelete.tasks, ({ id }) => id === task.id))

    yield* rpc('planner.updatePiece', { pieceId, title: 'Raised bed', status: 'ready', cost: 30 })
    yield* expectChange
    const edited = yield* readPiece
    assert.include(edited, { title: 'Raised bed', status: 'ready', cost: 30 })
  })
)

it.effect('persists document edits and todo changes over HTTP RPC and notifies WebSocket subscribers', () =>
  Effect.gen(function* () {
    const { rpc, expectChange } = yield* makeSubscribedHttpRpcClient()
    const { id: docId } = yield* rpc('planner.createDoc', { title: 'Planting notes', projectId: 'garden' })
    yield* expectChange

    const findDoc = rpc('planner.getSnapshot', undefined).pipe(
      Effect.map(({ docs }) => Arr.findFirst(docs, ({ id }) => id === docId))
    )
    const readDoc = findDoc.pipe(Effect.flatMap(Effect.fromOption))
    const created = yield* readDoc
    assert.include(created, { title: 'Planting notes', projectId: 'garden' })

    const item = { id: 'water', label: 'Water seedlings', done: false }
    const todo = PlannerDocBlock.cases.todo
    const blocks = [todo.make({ items: [item] })]
    yield* rpc('planner.updateDoc', { docId, title: 'Planting checklist', blocks })
    yield* expectChange
    const updated = yield* readDoc
    assert.strictEqual(updated.title, 'Planting checklist')
    assert.deepStrictEqual(updated.blocks, blocks)

    yield* rpc('planner.toggleDocTodo', { docId, itemId: item.id })
    yield* expectChange
    const toggled = yield* readDoc
    assert.deepStrictEqual(toggled.blocks, [todo.make({ items: [{ ...item, done: true }] })])

    yield* rpc('planner.deleteDoc', { docId })
    yield* expectChange
    const afterDelete = yield* findDoc
    assert.isTrue(Option.isNone(afterDelete))
  })
)

it.effect('serves static files and HTML navigation without masking API or RPC 404s', () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dist = yield* fs.makeTempDirectoryScoped()
    const shell = '<!doctype html><title>Example Planner</title>'
    yield* fs.writeFileString(path.join(dist, 'index.html'), shell)
    yield* fs.writeFileString(path.join(dist, 'example.js'), 'console.log("Example")')
    const { httpUrl } = yield* makeServer(Option.some(dist))

    const asset = yield* HttpClient.get(`${httpUrl}/example.js?v=1`)
    assert.strictEqual(asset.status, 200)
    const script = yield* asset.text
    assert.strictEqual(script, 'console.log("Example")')

    const headers = { Accept: 'text/html' }
    const page = yield* HttpClient.get(`${httpUrl}/projects/garden`, { headers })
    assert.strictEqual(page.status, 200)
    const html = yield* page.text
    assert.strictEqual(html, shell)
    yield* Effect.forEach(
      ['/api', '/api/unknown', '/rpc/unknown', '/missing.js'],
      (route) =>
        HttpClient.get(`${httpUrl}${route}`, { headers }).pipe(
          Effect.tap((response) => Effect.sync(() => assert.strictEqual(response.status, 404)))
        ),
      { concurrency: 1, discard: true }
    )
  }).pipe(Effect.provide([BunHttpServer.layerHttpServices, FetchHttpClient.layer]))
)
