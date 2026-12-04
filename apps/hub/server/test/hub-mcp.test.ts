import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import { CalendarEvent, CalendarMember, CalendarRepo, DayNote, InkStroke, demoMembers } from '@garage/calendar'
import { ChecklistCheck, ChecklistWeekResponse, ListChecklistsResponse } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { hubConfig } from '../src/config.js'
import { HubEventBus } from '../src/events.js'
import { defaultHubSettings, HubSettings } from '../src/household-schema.js'
import { hubTestRoutes } from './fixtures.js'

const protocolVersion = '2026-07-28'
const dateIso = '2024-02-26'
const strokes = [
  InkStroke.make([
    { x: 1, y: 2 },
    { x: 3, y: 4 },
  ]),
]
const exampleEvent = {
  title: 'Example event',
  startAtMs: 100,
  endAtMs: 200,
  description: '',
  location: '',
  allDay: false,
  memberIds: [],
}

const makeClient = Effect.fn('hub.test.makeMcpClient')(function* (options?: Parameters<typeof hubTestRoutes>[0]) {
  const routes = hubTestRoutes(options)
  const { handler } = yield* Effect.acquireRelease(
    Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
    ({ dispose }) => Effect.promise(dispose)
  )

  return {
    send: (path: string, init?: RequestInit) =>
      Effect.promise(() => handler(new Request(`http://localhost${path}`, init))),
    request: Effect.fn('hub.test.mcpRequest')(function* (
      method: 'tools/list' | 'tools/call',
      params: { name?: string; arguments?: Schema.JsonObject },
      headers?: Record<string, string>
    ) {
      const requestHeaders = new Headers(headers)
      requestHeaders.set('accept', 'application/json, text/event-stream')
      requestHeaders.set('content-type', 'application/json')
      requestHeaders.set('mcp-protocol-version', protocolVersion)
      requestHeaders.set('mcp-method', method)
      if (params.name !== undefined) {
        requestHeaders.set('mcp-name', params.name)
      }
      const body = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Json))({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': protocolVersion,
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      })
      return yield* Effect.promise(() =>
        handler(new Request('http://localhost/mcp', { method: 'POST', headers: requestHeaders, body }))
      )
    }),
  }
})

const readJson = <A>(response: Response, schema: Schema.Codec<A, unknown>) => {
  assert.strictEqual(response.status, 200)
  return Effect.promise(() => response.json()).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))
}

const DiscoveredTools = Schema.Struct({
  result: Schema.Struct({
    tools: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        annotations: Schema.Struct({ readOnlyHint: Schema.Boolean, destructiveHint: Schema.Boolean }),
      })
    ),
  }),
})

it.effect('discovers all 14 tools without a token and advertises their access hints', () =>
  Effect.gen(function* () {
    const { request } = yield* makeClient()
    const response = yield* request('tools/list', {})
    const { result } = yield* readJson(response, DiscoveredTools)
    assert.sameMembers(
      Arr.map(result.tools, ({ name }) => name),
      [
        'list_events',
        'create_event',
        'update_event',
        'delete_event',
        'list_calendar_sources',
        'trigger_calendar_sync',
        'get_day_note',
        'set_day_note_text',
        'list_checklists',
        'get_checklist_week',
        'toggle_checklist_check',
        'create_checklist',
        'list_household_members',
        'get_hub_settings',
      ]
    )
    const readonly = Arr.filter(result.tools, ({ annotations }) => annotations.readOnlyHint)
    assert.sameMembers(
      Arr.map(readonly, ({ name }) => name),
      [
        'list_events',
        'list_calendar_sources',
        'get_day_note',
        'list_checklists',
        'get_checklist_week',
        'list_household_members',
        'get_hub_settings',
      ]
    )
    const deletion = yield* Effect.fromOption(Arr.findFirst(result.tools, ({ name }) => name === 'delete_event'))
    assert.isTrue(deletion.annotations.destructiveHint)
  })
)

const callTool = <A>(
  request: Effect.Success<ReturnType<typeof makeClient>>['request'],
  name: string,
  args: Schema.JsonObject,
  schema: Schema.Codec<A, unknown>
) =>
  request('tools/call', { name, arguments: args }).pipe(
    Effect.flatMap((response) =>
      readJson(
        response,
        Schema.Struct({
          result: Schema.Struct({ isError: Schema.Literal(false), structuredContent: schema }),
        })
      )
    ),
    Effect.map(({ result }) => result.structuredContent)
  )

it.effect('shares household and mutation data and publishes successful MCP writes on the Hub event bus', () =>
  Effect.gen(function* () {
    const busContext = yield* Layer.build(HubEventBus.layer)
    const bus = Context.get(busContext, HubEventBus)
    const changes = yield* bus.subscribe
    const calendar = Layer.effectDiscard(
      Effect.flatMap(CalendarRepo, (repo) => repo.upsertDayNote(dateIso, { text: 'Example ink note', strokes }))
    ).pipe(
      Layer.provideMerge(CalendarRepo.layer),
      Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto]),
      Layer.orDie
    )
    const { request } = yield* makeClient({ calendar, events: Layer.succeedContext(busContext) })

    const members = yield* callTool(request, 'list_household_members', {}, Schema.Array(CalendarMember))
    assert.deepEqual(members, demoMembers)
    const settings = yield* callTool(request, 'get_hub_settings', {}, HubSettings)
    assert.deepEqual(settings, defaultHubSettings)

    const saved = yield* callTool(request, 'create_event', exampleEvent, CalendarEvent)
    assert.include(saved, { title: exampleEvent.title, sourceId: 'local' })
    const events = yield* callTool(request, 'list_events', { startAtMs: 0, endAtMs: 300 }, Schema.Array(CalendarEvent))
    assert.deepEqual(events, [saved])

    const updatedNote = yield* callTool(request, 'set_day_note_text', { dateIso, text: 'Example typed note' }, DayNote)
    assert.strictEqual(updatedNote.text, 'Example typed note')
    assert.deepEqual(updatedNote.strokes, strokes)
    const storedNote = yield* callTool(request, 'get_day_note', { dateIso }, Schema.NullOr(DayNote))
    assert.deepEqual(storedNote, updatedNote)

    const checklists = yield* callTool(request, 'list_checklists', {}, ListChecklistsResponse)
    const checklist = yield* Effect.fromOption(Arr.head(checklists))
    const item = yield* Effect.fromOption(Arr.head(checklist.items))
    const check = { id: checklist.id, itemId: item.id, dateIso, checked: true }
    const savedCheck = yield* callTool(request, 'toggle_checklist_check', check, ChecklistCheck)
    assert.include(savedCheck, { checklistId: checklist.id, itemId: item.id, dateIso, checked: true })
    const week = yield* callTool(
      request,
      'get_checklist_week',
      { id: checklist.id, weekStartIso: dateIso },
      ChecklistWeekResponse
    )
    assert.deepEqual(week.checks, [savedCheck])

    const updates = yield* changes.pipe(Stream.take(3), Stream.runCollect)
    assert.deepEqual(
      Arr.map(updates, ({ scope }) => scope),
      ['calendar', 'dayNote', 'checklists']
    )
  })
)

it.effect('requires the configured bearer token on MCP routes only', () =>
  Effect.gen(function* () {
    const token = 'example-test-token'
    const { mcpToken } = yield* hubConfig.parse(ConfigProvider.fromUnknown({ HUB_MCP_TOKEN: token }))
    const { request, send } = yield* makeClient({ mcpToken })
    const missing = yield* request('tools/list', {})
    assert.strictEqual(missing.status, 401)
    assert.strictEqual(missing.headers.get('www-authenticate'), 'Bearer')
    const wrong = yield* request('tools/list', {}, { authorization: 'Bearer wrong-test-token' })
    assert.strictEqual(wrong.status, 401)
    const get = yield* send('/mcp')
    assert.strictEqual(get.status, 401)
    const accepted = yield* request('tools/list', {}, { authorization: `Bearer ${token}` })
    yield* readJson(accepted, DiscoveredTools)
    const health = yield* send('/api/hub/health')
    assert.strictEqual(health.status, 200)
  })
)

const sessionProtocol = '2025-11-25'

const postMcp = (
  send: Effect.Success<ReturnType<typeof makeClient>>['send'],
  message: Schema.Json,
  headers?: Record<string, string>
) =>
  Schema.encodeEffect(Schema.fromJsonString(Schema.Json))(message).pipe(
    Effect.flatMap((body) =>
      send('/mcp', {
        method: 'POST',
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          ...headers,
        },
        body,
      })
    )
  )

it.effect('completes a 2025-11-25 session handshake and calls get_hub_settings', () =>
  Effect.gen(function* () {
    const token = 'example-session-token'
    const { mcpToken } = yield* hubConfig.parse(ConfigProvider.fromUnknown({ HUB_MCP_TOKEN: token }))
    const { send } = yield* makeClient({ mcpToken })
    const authorization = `Bearer ${token}`
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: sessionProtocol,
        capabilities: {},
        clientInfo: { name: 'garage-test', version: '0.0.0' },
      },
    }

    const missing = yield* postMcp(send, initialize)
    assert.strictEqual(missing.status, 401)
    assert.strictEqual(missing.headers.get('www-authenticate'), 'Bearer')

    const opened = yield* postMcp(send, initialize, { authorization })
    const openedBody = yield* readJson(
      opened,
      Schema.Struct({
        result: Schema.Struct({
          protocolVersion: Schema.Literal(sessionProtocol),
          serverInfo: Schema.Struct({ name: Schema.Literal('garage-hub') }),
        }),
      })
    )
    assert.strictEqual(openedBody.result.protocolVersion, sessionProtocol)
    const sessionId = opened.headers.get('mcp-session-id') ?? ''
    assert.notStrictEqual(sessionId, '')

    const initialized = yield* postMcp(
      send,
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { authorization, 'mcp-session-id': sessionId, 'mcp-protocol-version': sessionProtocol }
    )
    assert.strictEqual(initialized.status, 202)

    const listed = yield* postMcp(
      send,
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      { authorization, 'mcp-session-id': sessionId, 'mcp-protocol-version': sessionProtocol }
    )
    const { result: tools } = yield* readJson(listed, DiscoveredTools)
    assert.include(
      Arr.map(tools.tools, ({ name }) => name),
      'get_hub_settings'
    )

    const called = yield* postMcp(
      send,
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_hub_settings', arguments: {} },
      },
      { authorization, 'mcp-session-id': sessionId, 'mcp-protocol-version': sessionProtocol }
    )
    const { result } = yield* readJson(
      called,
      Schema.Struct({
        result: Schema.Struct({ isError: Schema.Literal(false), structuredContent: HubSettings }),
      })
    )
    assert.deepEqual(result.structuredContent, defaultHubSettings)
  })
)

it.effect('rejects cross-origin requests and unexpected tool parameters', () =>
  Effect.gen(function* () {
    const { request } = yield* makeClient()
    const foreign = yield* request('tools/list', {}, { origin: 'https://example.com' })
    assert.strictEqual(foreign.status, 403)
    const extra = yield* request('tools/call', {
      name: 'create_event',
      arguments: { ...exampleEvent, unexpected: true },
    })
    const { result } = yield* readJson(
      extra,
      Schema.Struct({
        result: Schema.Struct({
          isError: Schema.Boolean,
          content: Schema.Array(Schema.Struct({ text: Schema.String })),
        }),
      })
    )
    assert.isTrue(result.isError)
    const message = yield* Effect.fromOption(Arr.head(result.content))
    assert.include(message.text, 'unexpected')
  })
)
