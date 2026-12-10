import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import { CalendarEventWrite, CalendarRepo, DayNoteWrite, demoMembers } from '@garage/calendar'
import { ChecklistWrite } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schema from 'effect/Schema'
import * as Socket from 'effect/socket/Socket'
import * as SqlClient from 'effect/sql/SqlClient'

import { HubChangeEvent, HubEventBus } from '../src/events.js'
import { ExternalFeed } from '../src/feed.js'
import { defaultHubSettings, HubSettings } from '../src/household-schema.js'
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

it.effect('serves saved Suite Settings without Hub-specific fields', () =>
  Effect.gen(function* () {
    const { httpUrl } = yield* makeServer()
    const rpc = yield* makeHttpClient(httpUrl)
    yield* rpc('hub.updateSettings', {
      ...defaultHubSettings,
      timezone: 'America/Chicago',
      themePreset: 'custom',
      customBgHex: '#102030',
      customAccentHex: '#F3ACCE',
    })
    const suite = yield* rpc('garage.suiteSettings', undefined)
    assert.deepStrictEqual(suite, {
      timezone: 'America/Chicago',
      themePreset: 'custom',
      customBgHex: '#102030',
      customAccentHex: '#F3ACCE',
      members: demoMembers,
    })
  })
)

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
    assert.deepEqual(bootstrap, {
      members: [
        { id: 'alex', displayName: 'Alex', colorToken: 'blue' },
        { id: 'sam', displayName: 'Sam', colorToken: 'green' },
      ],
      settings: defaultHubSettings,
      demoMode: true,
      googleOAuthConfigured: false,
      feeds: [],
    })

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
    assert.deepStrictEqual(metadata, {
      members: [],
      settings: defaultHubSettings,
      demoMode: false,
      googleOAuthConfigured: false,
      feeds,
    })
    const checklists = yield* rpc('checklists.list', undefined)
    assert.deepStrictEqual(checklists, [])
    const events = yield* rpc('calendar.listEvents', { startAtMs: 0, endAtMs: 8_640_000_000_000_000 })
    assert.deepStrictEqual(events, [])
  })
)

it.effect('stores household members and display settings and returns them in bootstrap', () =>
  Effect.gen(function* () {
    const { socketUrl, httpUrl } = yield* makeServer()
    const socket = yield* makeSocketClient(socketUrl)
    const http = yield* makeHttpClient(httpUrl)

    const saved = yield* socket('hub.saveMember', { displayName: '  Member 1  ', colorToken: 'plum' })
    assert.match(saved.id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u)
    assert.include(saved, { displayName: 'Member 1', colorToken: 'plum' })
    const edited = yield* http('hub.saveMember', { id: saved.id, displayName: 'Member 2', colorToken: 'ochre' })
    assert.deepStrictEqual(edited, { ...saved, displayName: 'Member 2', colorToken: 'ochre' })
    const [first, second] = demoMembers
    const firstMember = yield* Effect.fromNullishOr(first)
    const secondMember = yield* Effect.fromNullishOr(second)
    const editedSeed = yield* socket('hub.saveMember', {
      id: firstMember.id,
      displayName: 'Member 3',
      colorToken: 'terracotta',
    })
    assert.strictEqual(editedSeed.id, firstMember.id)

    const settings = HubSettings.make({
      hubTitle: '  Example Hub  ',
      clockFormat: '24h',
      defaultEink: true,
      showPinnedNote: false,
      showRemindersOnBoard: false,
      timezone: 'America/Chicago',
      themePreset: 'custom',
      customBgHex: '#102030',
      customAccentHex: '#EF4789',
    })
    const updated = yield* http('hub.updateSettings', settings)
    assert.deepStrictEqual(updated, { ...settings, hubTitle: 'Example Hub' })
    const bootstrap = yield* socket('hub.bootstrap', undefined)
    assert.deepStrictEqual(bootstrap, {
      members: [editedSeed, secondMember, edited],
      settings: updated,
      demoMode: true,
      googleOAuthConfigured: false,
      feeds: [],
    })

    const badName = yield* http('hub.saveMember', { displayName: '   ', colorToken: 'green' }).pipe(Effect.flip)
    const badTitle = yield* socket('hub.updateSettings', { ...settings, hubTitle: '   ' }).pipe(Effect.flip)
    assert.strictEqual(badName._tag, 'HouseholdValidationError')
    assert.strictEqual(badTitle._tag, 'HouseholdValidationError')
    const updatedAgain = yield* socket('hub.updateSettings', { ...updated, showPinnedNote: true })
    yield* socket('hub.deleteMember', { id: saved.id })
    const afterDelete = yield* http('hub.bootstrap', undefined)
    assert.deepStrictEqual(afterDelete, { ...bootstrap, members: [editedSeed, secondMember], settings: updatedAgain })
    const missing = yield* http('hub.deleteMember', { id: saved.id }).pipe(Effect.flip)
    assert.strictEqual(missing._tag, 'HouseholdNotFoundError')
  })
)

it.effect('migrates legacy settings without losing data and keeps new values across restarts', () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const directory = yield* fs.makeTempDirectoryScoped()
    const databasePath = path.join(directory, 'household.sqlite')
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`CREATE TABLE hub_settings (
        id INTEGER PRIMARY KEY, hub_title TEXT NOT NULL, clock_format TEXT NOT NULL,
        default_eink INTEGER NOT NULL, show_pinned_note INTEGER NOT NULL, show_reminders_on_board INTEGER NOT NULL
      )`
      yield* sql`INSERT INTO hub_settings VALUES (1, 'Original Hub', '24h', 1, 0, 1)`
    }).pipe(Effect.provide(SqliteClient.layer({ filename: databasePath })))
    const expected = yield* Effect.scoped(
      Effect.gen(function* () {
        const { httpUrl } = yield* makeServer({ demoMode: false, databasePath })
        const http = yield* makeHttpClient(httpUrl)
        const before = yield* http('hub.bootstrap', undefined)
        assert.deepStrictEqual(before.settings, {
          ...defaultHubSettings,
          hubTitle: 'Original Hub',
          clockFormat: '24h',
          defaultEink: true,
          showPinnedNote: false,
        })
        const member = yield* http('hub.saveMember', { displayName: 'Member 1', colorToken: 'green' })
        const settings = yield* http('hub.updateSettings', {
          ...before.settings,
          timezone: 'America/New_York',
          themePreset: 'custom',
          customBgHex: '#263045',
          customAccentHex: '#F9A5CE',
        })
        return { members: [member], settings, feeds: [], demoMode: true, googleOAuthConfigured: false }
      })
    )
    const { httpUrl } = yield* makeServer({ databasePath })
    const http = yield* makeHttpClient(httpUrl)
    const loaded = yield* http('hub.bootstrap', undefined)
    assert.deepStrictEqual(loaded, expected)
  }).pipe(Effect.provide(BunHttpServer.layerHttpServices))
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
      strokeColors: ['#16A34A', null],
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
    assert.deepStrictEqual(savedNote.strokeColors, note.strokeColors)
    const dayNotes = yield* rpc('calendar.listDayNotes', { startDateIso: dateIso, endDateIso: '2025-01-03' })
    assert.deepStrictEqual(dayNotes, [savedNote])

    const sources = yield* rpc('calendar.listSources', undefined)
    assert.deepStrictEqual(
      Arr.map(sources, ({ id }) => id),
      ['local']
    )
    const sync = yield* rpc('calendar.triggerSync', undefined)
    assert.deepStrictEqual(sync, { syncedSources: 0, skippedSources: 0 })
  })
)

it.effect('assigns an entire Google series without remote write credentials', () =>
  Effect.gen(function* () {
    const calendar = Layer.effectDiscard(
      Effect.gen(function* () {
        const repo = yield* CalendarRepo
        const id = 'test-calendar'
        yield* repo.upsertGoogleSource({ id, name: 'Example', externalCalendarId: 'test-remote', isActive: true })
        const source = yield* repo.getGoogleSource(id)
        yield* repo.applySync(source, {
          mode: 'replace',
          syncToken: 'test-cursor',
          changes: Arr.map(['test-first', 'test-second'], (externalId) => ({
            kind: 'upsert' as const,
            externalId,
            recurringEventId: 'test-series',
            event: exampleEvent,
          })),
        })
      })
    ).pipe(
      Layer.provideMerge(CalendarRepo.layer),
      Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto])
    )
    const seeded = yield* Layer.build(calendar)
    const { httpUrl } = yield* makeServer({ calendar: Layer.succeedContext(seeded), demoMode: false })
    const rpc = yield* makeHttpClient(httpUrl)
    const range = { startAtMs: 0, endAtMs: 300 }
    const events = yield* rpc('calendar.listEvents', range)
    const selected = yield* Effect.fromOption(Arr.head(events))
    assert.equal(selected.recurringEventId, 'test-series')
    const memberIds = ['test-member']
    const event = { ...exampleEvent, memberIds, applyMembersToSeries: true }
    yield* rpc('calendar.updateEvent', { id: selected.id, event })
    const after = yield* rpc('calendar.listEvents', range)
    assert.deepEqual(
      after,
      Arr.map(events, (current) => ({ ...current, memberIds }))
    )

    const failure = yield* rpc('calendar.updateEvent', {
      id: selected.id,
      event: { ...event, title: 'Changed title', memberIds: [] },
    }).pipe(Effect.flip)
    assert.equal(failure._tag, 'CalendarSyncError')
    const unchanged = yield* rpc('calendar.listEvents', range)
    assert.deepEqual(unchanged, after)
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
    const missingMember = yield* http('hub.deleteMember', { id: 'missing-member' }).pipe(Effect.flip)
    assert.strictEqual(missingMember._tag, 'HouseholdNotFoundError')
    yield* http('calendar.createEvent', exampleEvent)
    yield* http('calendar.updateSource', { id: 'local', isActive: true, ownerMemberId: null, colorToken: 'plum' })
    const sources = yield* second('calendar.listSources', undefined)
    assert.deepStrictEqual(sources, [
      {
        id: 'local',
        name: 'Local',
        provider: 'local',
        lastSyncAt: null,
        isActive: true,
        ownerMemberId: null,
        colorToken: 'plum',
      },
    ])
    yield* http('calendar.upsertDayNote', { dateIso: '2024-02-26', note: { text: 'Example note', strokes: [] } })
    const member = yield* http('hub.saveMember', { displayName: 'Member 1', colorToken: 'blue' })
    const sharedSettings = {
      ...defaultHubSettings,
      timezone: 'America/Chicago',
      themePreset: 'pink',
    } satisfies HubSettings
    yield* second('hub.updateSettings', sharedSettings)
    assert.deepStrictEqual((yield* first('hub.bootstrap', undefined)).settings, sharedSettings)
    yield* first('hub.deleteMember', { id: member.id })
    const updates = yield* Queue.takeN(firstUpdates, 6)
    assert.deepStrictEqual(
      Arr.map(updates, ({ scope }) => scope),
      ['calendar', 'calendar', 'dayNote', 'household', 'household', 'household']
    )
    const otherUpdates = yield* Queue.takeN(secondUpdates, 6)
    assert.deepStrictEqual(otherUpdates, updates)
  })
)
