import { assert, it } from '@effect/vitest'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Rec from 'effect/Record'
import * as Redacted from 'effect/Redacted'

import { GoogleOAuthClient, GoogleOAuthConfig } from '../src/index.js'

const redirectUrl = 'http://localhost:3000/api/auth/google/callback'
const config = { clientId: 'test-client', clientSecret: Redacted.make('test-secret'), redirectUrl }
const fakeHttp = HttpClient.make((request, url) =>
  Effect.gen(function* () {
    assert.strictEqual(url.href, 'https://oauth2.googleapis.com/token')
    assert.strictEqual(request.method, 'POST')
    assert.include(request.headers['content-type'], 'application/x-www-form-urlencoded')
    const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
    const params = yield* Effect.promise(() => webRequest.text()).pipe(Effect.map((body) => new URLSearchParams(body)))
    assert.strictEqual(params.get('client_id'), 'test-client')
    assert.strictEqual(params.get('client_secret'), 'test-secret')
    if (params.get('grant_type') === 'refresh_token') {
      assert.strictEqual(params.get('refresh_token'), 'test-refresh')
      return HttpClientResponse.fromWeb(request, Response.json({ access_token: 'test-refreshed-access' }))
    }
    assert.strictEqual(params.get('grant_type'), 'authorization_code')
    assert.strictEqual(params.get('redirect_uri'), redirectUrl)
    if (params.get('code') !== 'test-code') {
      return HttpClientResponse.fromWeb(request, Response.json({ error: 'invalid_grant' }, { status: 400 }))
    }
    return HttpClientResponse.fromWeb(
      request,
      Response.json({ access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 })
    )
  })
)
const oauthLayer = GoogleOAuthClient.layer.pipe(
  Layer.provide([
    Layer.succeed(GoogleOAuthConfig, config),
    Layer.succeed(HttpClient.HttpClient, fakeHttp),
    SecureRandom.layerWebCrypto,
  ])
)

it.effect('builds a Google consent URL with the calendar scope, state, and offline access', () =>
  Effect.gen(function* () {
    const oauth = yield* GoogleOAuthClient
    const state = yield* oauth.generateState
    const nextState = yield* oauth.generateState
    assert.match(state, /^[A-Za-z0-9_-]{43}$/u)
    assert.notEqual(state, nextState)
    const consent = oauth.buildAuthUrl(state)
    assert.equal(`${consent.origin}${consent.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.deepEqual(Rec.fromEntries(consent.searchParams), {
      client_id: 'test-client',
      redirect_uri: redirectUrl,
      scope: 'https://www.googleapis.com/auth/calendar',
      access_type: 'offline',
      prompt: 'consent',
      response_type: 'code',
      state,
    })
  }).pipe(Effect.provide(oauthLayer))
)

it.effect('exchanges a code and refreshes its redacted access token using form requests', () =>
  Effect.gen(function* () {
    const oauth = yield* GoogleOAuthClient
    const tokens = yield* oauth.exchangeCode('test-code')
    const refreshToken = yield* Effect.fromOption(tokens.refreshToken)
    assert.isTrue(Option.isSome(tokens.refreshToken))
    assert.equal(Redacted.value(tokens.accessToken), 'test-access')
    assert.equal(Redacted.value(refreshToken), 'test-refresh')
    assert.equal(tokens.expiresIn, 3600)
    const refreshed = yield* oauth.refreshAccessToken(refreshToken)
    assert.equal(Redacted.value(refreshed.accessToken), 'test-refreshed-access')
    const rejected = yield* oauth.exchangeCode('invalid-code').pipe(Effect.flip)
    assert.equal(rejected._tag, 'CalendarSyncError')
  }).pipe(Effect.provide(oauthLayer))
)
