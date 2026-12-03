import {
  CalendarRepo,
  CalendarSyncError,
  GoogleOAuthClient,
  GoogleOAuthConfig,
  TokenCipher,
  listRemoteCalendars,
  prepareCalendarSync,
} from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Base64Url from 'effect/encoding/Base64Url'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { HubEventBus } from './events.js'

const authPath = '/api/auth/google'
const cookieName = 'hub_google_oauth_state'
const privateHeaders = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
const jsonError = (status: number, error: string) =>
  HttpServerResponse.jsonUnsafe({ error }, { status, headers: privateHeaders })

export const prepareGoogleOAuthRoutes = Effect.gen(function* () {
  const oauth = yield* Effect.serviceOption(GoogleOAuthClient)
  const cipher = yield* Effect.serviceOption(TokenCipher)
  const config = yield* Effect.serviceOption(GoogleOAuthConfig)
  const http = yield* Effect.serviceOption(HttpClient.HttpClient)
  const configured = Option.all({ oauth, cipher, config, http })
  const startPath = `${authPath}/start` as const
  const callbackPath = `${authPath}/callback` as const
  if (Option.isNone(configured)) {
    const disabled = jsonError(503, 'Google Calendar OAuth is not configured')
    return {
      googleOAuthConfigured: false,
      routes: HttpRouter.addAll([
        HttpRouter.route('GET', startPath, Effect.succeed(disabled)),
        HttpRouter.route('GET', callbackPath, Effect.succeed(disabled)),
      ]),
    }
  }

  const {
    oauth: client,
    cipher: tokens,
    config: { redirectUrl },
    http: googleHttp,
  } = configured.value
  const repo = yield* CalendarRepo
  const bus = yield* HubEventBus
  const sync = yield* prepareCalendarSync
  const encoder = new TextEncoder()
  const cookie = {
    httpOnly: true,
    sameSite: 'lax',
    path: authPath,
    secure: Str.startsWith('https://')(redirectUrl),
  } as const
  const setStateCookie = (state: string, maxAge: '10 minutes' | '0 seconds') =>
    HttpServerResponse.setCookieUnsafe(cookieName, state, { ...cookie, maxAge })
  const clearStateCookie = setStateCookie('', '0 seconds')

  const start = client.generateState.pipe(
    Effect.map((state) =>
      HttpServerResponse.redirect(client.buildAuthUrl(state), { headers: privateHeaders }).pipe(
        setStateCookie(state, '10 minutes')
      )
    )
  )

  const connect = Effect.fn('hub.oauth.connect')(function* (code: string) {
    const { accessToken, refreshToken } = yield* client.exchangeCode(code)
    if (Option.isNone(refreshToken)) {
      return yield* CalendarSyncError.make({
        message: 'Google did not issue a refresh token; reconnect and grant access',
      })
    }
    const calendars = yield* listRemoteCalendars(accessToken).pipe(
      Effect.provideService(HttpClient.HttpClient, googleHttp)
    )
    if (Arr.isReadonlyArrayEmpty(calendars)) {
      return yield* CalendarSyncError.make({ message: 'No writable Google calendars found' })
    }
    yield* repo.withGoogleOperation(
      Effect.forEach(
        calendars,
        Effect.fn('hub.oauth.saveCalendar')(function* (calendar) {
          // Public source IDs must not reveal Google's calendar IDs (which can be email addresses).
          const digest = yield* Effect.tryPromise({
            try: () => crypto.subtle.digest('SHA-256', encoder.encode(calendar.id)),
            catch: () => CalendarSyncError.make({ message: 'Could not identify Google Calendar source' }),
          })
          const id = `google-${Base64Url.encode(new Uint8Array(digest))}`
          const encrypted = yield* tokens.encrypt(id, refreshToken.value)
          yield* repo.upsertGoogleSource({
            id,
            name: calendar.name,
            externalCalendarId: calendar.id,
            isActive: calendar.primary,
            encryptedRefreshToken: encoder.encode(encrypted),
          })
        }),
        { concurrency: 1, discard: true }
      )
    )
    // Connection is saved. A failed initial pull can be retried from Settings or by background sync.
    yield* sync().pipe(Effect.catch(() => Effect.logWarning('Initial Google Calendar sync failed')))
    yield* bus.publish('calendar')
  })

  const callback = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const { code, state } = yield* HttpServerRequest.ParsedSearchParams
    if (typeof state !== 'string' || state.length === 0 || state !== request.cookies[cookieName]) {
      return jsonError(400, 'Invalid Google OAuth state')
    }
    if (typeof code !== 'string' || code.length === 0) {
      return clearStateCookie(jsonError(400, 'Missing Google authorization code'))
    }
    return yield* connect(code).pipe(
      Effect.tapError((error) => Effect.logWarning('Google Calendar connection failed', { kind: error._tag })),
      Effect.as(HttpServerResponse.redirect('/settings?google=connected', { headers: privateHeaders })),
      Effect.catchTag('CalendarSyncError', ({ message }) => Effect.succeed(jsonError(502, message))),
      Effect.orElseSucceed(() => jsonError(500, 'Could not save the Google Calendar connection')),
      Effect.map(clearStateCookie)
    )
  })

  return {
    googleOAuthConfigured: true,
    routes: HttpRouter.addAll([
      HttpRouter.route('GET', startPath, start),
      HttpRouter.route('GET', callbackPath, callback),
    ]),
  }
})
