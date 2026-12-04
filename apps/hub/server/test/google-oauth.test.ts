import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import { CalendarRepo, GoogleOAuthClient, GoogleOAuthConfig, TokenCipher } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Base64 from 'effect/encoding/Base64'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import { hubConfig } from '../src/config.js'
import { HubEventBus } from '../src/events.js'
import { HubRpcGroup } from '../src/rpc.js'
import { hubTestRoutes } from './fixtures.js'

const authPath = '/api/auth/google'
const calendarPath = '/calendar/v3/calendars/test-primary/events'
const range = { startAtMs: 0, endAtMs: 2_000_000_000_000 }
const remoteEvent = {
  id: 'test-existing',
  summary: 'Remote appointment',
  start: { date: '2025-01-02' },
  end: { date: '2025-01-03' },
}
const newEvent = {
  title: 'Hub appointment',
  location: 'Home',
  description: '',
  startAtMs: 86_400_000,
  endAtMs: 172_800_000,
  allDay: true,
  memberIds: ['test-member'],
}
const cipherLayer = TokenCipher.layer(Redacted.make(new Uint8Array(32).fill(23))).pipe(
  Layer.provide(SecureRandom.layerWebCrypto),
  Layer.orDie
)

const makeWebClient = Effect.fn('hub.test.oauth.makeWebClient')(function* (routes: ReturnType<typeof hubTestRoutes>) {
  const { handler } = yield* Effect.acquireRelease(
    Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
    ({ dispose }) => Effect.promise(dispose)
  )
  return handler
})

it.effect('requires a complete OAuth config and validates the key without disclosing it', () =>
  Effect.gen(function* () {
    const client = { GOOGLE_CLIENT_ID: 'test-id', GOOGLE_CLIENT_SECRET: 'test-secret' }
    const incomplete = yield* hubConfig.parse(ConfigProvider.fromUnknown(client))
    assert.isTrue(Option.isNone(incomplete.googleOAuth))
    assert.equal(incomplete.googleRedirectUrl.href, `http://localhost:3000${authPath}/callback`)
    const invalid = yield* hubConfig
      .parse(ConfigProvider.fromUnknown({ ...client, ENCRYPTION_KEY: 'invalid-key-example' }))
      .pipe(Effect.flip)
    assert.notInclude(invalid.message, 'invalid-key-example')
    const tooShort = yield* hubConfig
      .parse(ConfigProvider.fromUnknown({ ...client, ENCRYPTION_KEY: Base64.encode(new Uint8Array(31)) }))
      .pipe(Effect.flip)
    assert.equal(tooShort._tag, 'ConfigError')
    const bytes = new Uint8Array(32).fill(17)
    const parsed = yield* hubConfig.parse(
      ConfigProvider.fromUnknown({ ...client, ENCRYPTION_KEY: Base64.encode(bytes) })
    )
    const oauth = yield* Effect.fromOption(parsed.googleOAuth)
    assert.deepEqual(Redacted.value(oauth.encryptionKey), bytes)
    assert.equal(Redacted.value(oauth.clientSecret), 'test-secret')
  })
)

it.effect('returns 503 at the OAuth HTTP edge when not configured', () =>
  Effect.gen(function* () {
    const handler = yield* makeWebClient(hubTestRoutes())
    const response = yield* Effect.promise(() => handler(new Request(`http://localhost${authPath}/start`)))
    assert.equal(response.status, 503)
  })
)

it.effect('checks OAuth state, encrypts tokens, syncs the primary source, and writes events via RPC', () =>
  Effect.gen(function* () {
    const requests: Array<string> = []
    const changes: Array<string> = []
    const remote = HttpClient.make((request, url) =>
      Effect.gen(function* () {
        requests.push(`${request.method} ${url.pathname}`)
        const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
        const json = (body: unknown, status = 200) =>
          HttpClientResponse.fromWeb(request, Response.json(body, { status }))
        if (url.origin === 'https://oauth2.googleapis.com') {
          const body = yield* Effect.promise(() => webRequest.text())
          const form = new URLSearchParams(body)
          if (form.get('grant_type') === 'authorization_code') {
            assert.equal(form.get('code'), 'test-code')
            return json({ access_token: 'test-discovery-access', refresh_token: 'test-refresh', expires_in: 3600 })
          }
          assert.equal(form.get('grant_type'), 'refresh_token')
          assert.equal(form.get('refresh_token'), 'test-refresh')
          return json({ access_token: 'test-refreshed-access' })
        }
        assert.equal(url.hostname, 'www.googleapis.com')
        if (url.pathname === '/calendar/v3/users/me/calendarList') {
          assert.equal(request.headers.authorization, 'Bearer test-discovery-access')
          if (url.searchParams.get('pageToken') === 'test-page') {
            return json({ items: [{ id: 'test-secondary', summaryOverride: 'Secondary', accessRole: 'writer' }] })
          }
          return json({
            items: [
              { id: 'test-primary', summary: 'Primary', primary: true, accessRole: 'owner' },
              { id: 'test-read-only', summary: 'Read-only', accessRole: 'reader' },
            ],
            nextPageToken: 'test-page',
          })
        }
        assert.equal(request.headers.authorization, 'Bearer test-refreshed-access')
        if (url.pathname === calendarPath && request.method === 'GET') {
          return json({ items: [remoteEvent], nextSyncToken: 'test-sync-cursor' })
        }
        if (url.pathname === calendarPath && request.method === 'POST') {
          const body = yield* Effect.promise(() => webRequest.text())
          const payload = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(body).pipe(Effect.orDie)
          assert.deepEqual(payload, {
            summary: 'Hub appointment',
            description: '',
            location: 'Home',
            start: { date: '1970-01-02' },
            end: { date: '1970-01-03' },
          })
          return json({ id: 'test-created' })
        }
        if (url.pathname === `${calendarPath}/test-created` && request.method === 'GET') {
          return json({ id: 'test-created', etag: '"test-version"', reminders: { useDefault: true } })
        }
        if (url.pathname === `${calendarPath}/test-created` && request.method === 'PUT') {
          const body = yield* Effect.promise(() => webRequest.text())
          assert.include(body, 'Edited appointment')
          assert.equal(request.headers['if-match'], '"test-version"')
          assert.include(body, '"reminders":{"useDefault":true}')
          return json({ id: 'test-created' })
        }
        if (url.pathname === `${calendarPath}/test-created` && request.method === 'DELETE') {
          return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
        }
        return yield* Effect.die(new Error(`Unexpected canned Google request: ${request.method} ${url.pathname}`))
      })
    )
    const google = GoogleOAuthClient.layer.pipe(
      Layer.provideMerge([
        cipherLayer,
        Layer.succeed(GoogleOAuthConfig, {
          clientId: 'test-client',
          clientSecret: Redacted.make('test-secret'),
          redirectUrl: `https://hub.example.test${authPath}/callback`,
        }),
        Layer.succeed(HttpClient.HttpClient, remote),
        SecureRandom.layerWebCrypto,
      ])
    )
    const calendar = yield* CalendarRepo.layer.pipe(
      Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto]),
      Layer.build
    )
    const repo = Context.get(calendar, CalendarRepo)
    const events = Layer.succeed(HubEventBus, {
      publish: (scope) =>
        Effect.sync(() => {
          changes.push(scope)
        }),
      subscribe: Effect.succeed(Stream.never),
    })
    const handler = yield* makeWebClient(
      hubTestRoutes({ demoMode: false, calendar: Layer.succeedContext(calendar), google, events })
    )
    const send = (path: string, cookie?: string) =>
      Effect.promise(() =>
        handler(new Request(`https://hub.example.test${path}`, cookie === undefined ? {} : { headers: { cookie } }))
      )
    const hubHttp = HttpClient.make((request) =>
      HttpClientRequest.toWeb(request).pipe(
        Effect.orDie,
        Effect.flatMap((webRequest) => Effect.promise(() => handler(webRequest))),
        Effect.map((response) => HttpClientResponse.fromWeb(request, response))
      )
    )
    const rpc = yield* RpcClient.make(HubRpcGroup, { flatten: true }).pipe(
      Effect.provide(
        RpcClient.layerProtocolHttp({ url: 'https://hub.example.test/rpc/http' }).pipe(
          Layer.provide([RpcSerialization.layerNdjson, Layer.succeed(HttpClient.HttpClient, hubHttp)])
        )
      )
    )

    const metadata = yield* rpc('hub.bootstrap', undefined)
    assert.isTrue(metadata.googleOAuthConfigured)
    const start = yield* send(`${authPath}/start`)
    assert.equal(start.status, 302)
    const location = yield* Effect.fromNullishOr(start.headers.get('location'))
    const state = yield* Effect.fromNullishOr(new URL(location).searchParams.get('state'))
    const setCookie = yield* Effect.fromNullishOr(start.headers.get('set-cookie'))
    assert.include(setCookie, `=${state};`)
    assert.include(setCookie, 'HttpOnly')
    assert.include(setCookie, `Path=${authPath}`)
    assert.include(setCookie, 'SameSite=Lax')
    assert.include(setCookie, 'Max-Age=600')
    assert.include(setCookie, 'Secure')
    const [cookie] = Str.split(setCookie, ';')
    const mismatched = yield* send(`${authPath}/callback?code=test-code&state=wrong`, cookie)
    assert.equal(mismatched.status, 400)
    const missingCookie = yield* send(`${authPath}/callback?code=test-code&state=${state}`)
    assert.equal(missingCookie.status, 400)
    assert.deepEqual(requests, [])
    const callback = yield* send(`${authPath}/callback?code=test-code&state=${state}`, cookie)
    assert.equal(callback.status, 302)
    assert.equal(callback.headers.get('location'), '/settings?google=connected')
    assert.include(callback.headers.get('set-cookie'), 'Max-Age=0')
    assert.deepEqual(changes, ['calendar'])

    const sources = yield* rpc('calendar.listSources', undefined)
    assert.lengthOf(sources, 3)
    const primary = yield* Effect.fromOption(Arr.findFirst(sources, ({ name }) => name === 'Primary'))
    const secondary = yield* Effect.fromOption(Arr.findFirst(sources, ({ name }) => name === 'Secondary'))
    assert.isTrue(primary.isActive)
    assert.isNotNull(primary.lastSyncAt)
    assert.isFalse(secondary.isActive)
    assert.isNull(secondary.lastSyncAt)
    assert.hasAllKeys(primary, ['id', 'name', 'provider', 'isActive', 'lastSyncAt', 'ownerMemberId', 'colorToken'])
    assert.equal(primary.colorToken, 'ochre')
    assert.notInclude(primary.id, 'test-primary')
    const cipher = yield* TokenCipher.pipe(Effect.provide(cipherLayer))
    yield* Effect.forEach(
      [primary, secondary],
      (source) =>
        Effect.gen(function* () {
          const stored = yield* repo.getSourceRefreshToken(source.id).pipe(Effect.flatMap(Effect.fromOption))
          const encrypted = new TextDecoder().decode(stored)
          assert.notInclude(encrypted, 'test-refresh')
          const decrypted = yield* cipher.decrypt(source.id, encrypted)
          assert.equal(Redacted.value(decrypted), 'test-refresh')
        }),
      { concurrency: 1, discard: true }
    )
    const imported = yield* rpc('calendar.listEvents', range)
    assert.deepEqual(
      Arr.map(imported, ({ externalId }) => externalId),
      ['test-existing']
    )

    const created = yield* rpc('calendar.createEvent', { ...newEvent, sourceId: primary.id })
    assert.equal(created.externalId, 'test-created')
    assert.equal(created.sourceId, primary.id)
    const updated = yield* rpc('calendar.updateEvent', {
      id: created.id,
      event: { ...newEvent, title: 'Edited appointment' },
    })
    assert.equal(updated.title, 'Edited appointment')
    const stored = yield* rpc('calendar.getEvent', { id: created.id })
    assert.deepEqual(stored, updated)
    yield* rpc('calendar.deleteEvent', { id: created.id })
    const deleted = yield* rpc('calendar.getEvent', { id: created.id }).pipe(Effect.flip)
    assert.equal(deleted._tag, 'CalendarNotFoundError')

    const local = yield* rpc('calendar.createEvent', newEvent)
    yield* rpc('calendar.updateSource', {
      id: primary.id,
      isActive: false,
      ownerMemberId: 'test-member',
      colorToken: 'green',
    })
    const updatedSources = yield* rpc('calendar.listSources', undefined)
    assert.deepInclude(updatedSources, {
      ...primary,
      isActive: false,
      ownerMemberId: 'test-member',
      colorToken: 'green',
    })
    const paused = yield* rpc('calendar.listEvents', range)
    assert.deepEqual(paused, [local])
    yield* rpc('calendar.disconnectSource', { id: primary.id })
    const remaining = yield* rpc('calendar.listSources', undefined)
    assert.lengthOf(remaining, 2)
    const token = yield* repo.getSourceRefreshToken(primary.id)
    assert.isTrue(Option.isNone(token))
    const disconnectLocal = yield* rpc('calendar.disconnectSource', { id: local.sourceId }).pipe(Effect.flip)
    assert.equal(disconnectLocal._tag, 'CalendarNotFoundError')
    yield* repo.upsertGoogleSource({
      id: primary.id,
      name: 'Primary',
      externalCalendarId: 'test-primary',
      isActive: true,
    })
    const afterReconnect = yield* rpc('calendar.listEvents', range)
    assert.deepEqual(afterReconnect, [local])
    const missing = yield* rpc('calendar.createEvent', { ...newEvent, sourceId: primary.id }).pipe(Effect.flip)
    assert.equal(missing._tag, 'CalendarSyncError')
    assert.lengthOf(changes, 7)
    assert.deepEqual(requests, [
      'POST /token',
      'GET /calendar/v3/users/me/calendarList',
      'GET /calendar/v3/users/me/calendarList',
      'POST /token',
      `GET ${calendarPath}`,
      'POST /token',
      `POST ${calendarPath}`,
      'POST /token',
      `GET ${calendarPath}/test-created`,
      `PUT ${calendarPath}/test-created`,
      'POST /token',
      `DELETE ${calendarPath}/test-created`,
    ])
  })
)
