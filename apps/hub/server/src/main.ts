import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as BunRuntime from '@effect/platform-bun/BunRuntime'
import * as BunServices from '@effect/platform-bun/BunServices'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import {
  CalendarRepo,
  CalendarSyncProvider,
  GoogleOAuthClient,
  GoogleOAuthConfig,
  TokenCipher,
  calendarSyncDisabled,
  googleCalendarAccessTokenLayer,
  seedDemoCalendar,
  syncCalendars,
} from '@garage/calendar'
import { ChecklistRepo, seedDemoChecklists } from '@garage/checklists'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as UrlParams from 'effect/http/UrlParams'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as Schedule from 'effect/Schedule'
import * as Str from 'effect/String'

import { hubConfig } from './config.js'
import { HubEventBus } from './events.js'
import { externalFeedDisabled } from './feed.js'
import { HouseholdRepo, seedDemoHousehold } from './household.js'
import { buildHubRouter } from './server.js'

const backgroundSync = Layer.effectDiscard(
  Effect.gen(function* () {
    const bus = yield* HubEventBus
    yield* syncCalendars.pipe(
      Effect.tap(({ syncedSources }) => (syncedSources > 0 ? bus.publish('calendar') : Effect.void)),
      Effect.catchCause(() => Effect.logWarning('Background Google Calendar sync failed')),
      Effect.repeat(Schedule.spaced('15 minutes')),
      Effect.forkScoped
    )
  })
)

const app = Effect.gen(function* () {
  const { host, port, databasePath, demoMode, webDist, mcpToken, googleAccessToken, googleOAuth, googleRedirectUrl } =
    yield* hubConfig
  if (databasePath !== ':memory:') {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(path.dirname(databasePath), { recursive: true })
  }

  const repos = Layer.mergeAll(CalendarRepo.layer, ChecklistRepo.layer, HouseholdRepo.layer).pipe(
    Layer.provide([SqliteClient.layer({ filename: databasePath }), SecureRandom.layerWebCrypto])
  )
  const seedDemo = seedDemoCalendar().pipe(Effect.andThen(seedDemoChecklists()), Effect.andThen(seedDemoHousehold()))
  const storage = Layer.effectDiscard(demoMode ? seedDemo : Effect.void).pipe(Layer.provideMerge(repos))
  const oauth = Option.match(googleOAuth, {
    onNone: () => Layer.empty,
    onSome: ({ clientId, clientSecret, encryptionKey }) => {
      const config = Layer.succeed(GoogleOAuthConfig, { clientId, clientSecret, redirectUrl: googleRedirectUrl.href })
      const client = GoogleOAuthClient.layer.pipe(
        Layer.provideMerge([config, FetchHttpClient.layer, SecureRandom.layerWebCrypto])
      )
      return Layer.mergeAll(client, TokenCipher.layer(encryptionKey).pipe(Layer.provide(SecureRandom.layerWebCrypto)))
    },
  })
  const staticToken = Option.match(googleAccessToken, {
    onNone: () => Layer.empty,
    onSome: (accessToken) => googleCalendarAccessTokenLayer({ accessToken }),
  })
  const googleEnabled = Option.isSome(googleOAuth) || Option.isSome(googleAccessToken)
  const services = (googleEnabled ? CalendarSyncProvider.layer : calendarSyncDisabled).pipe(
    Layer.provideMerge([storage, oauth, staticToken, FetchHttpClient.layer, externalFeedDisabled, HubEventBus.layer])
  )
  const routes = buildHubRouter({ demoMode, webDist, mcpToken })
  const server = HttpRouter.serve(routes, { disableListenLog: true }).pipe(
    Layer.provide(BunHttpServer.layer({ hostname: host, port }))
  )
  const runtime = (googleEnabled ? Layer.merge(server, backgroundSync) : server).pipe(Layer.provide(services))
  const urlHost = Str.includes(':')(host) && !Str.startsWith('[')(host) ? `[${host}]` : host
  const startupLog = Effect.logInfo('Hub listening').pipe(Effect.annotateLogs({ url: `http://${urlHost}:${port}` }))

  return startupLog.pipe(Layer.effectDiscard, Layer.provide(runtime))
}).pipe(Layer.unwrap, Layer.provide(BunServices.layer))

const program = Effect.gen(function* () {
  // @effect-diagnostics-next-line unstableApiUsage:off -- Keep authorization codes out of HTTP request spans.
  const urlParamRedaction = UrlParams.CurrentRedactedNames
  // @effect-diagnostics-next-line unstableApiUsage:off -- Preserve the HTTP library's default redactions.
  const redactedParams = yield* urlParamRedaction
  // @effect-diagnostics-next-line unstableApiUsage:off -- Redact OAuth query parameters before HTTP tracing begins.
  return yield* Layer.launch(app).pipe(Effect.provideService(urlParamRedaction, [...redactedParams, 'code', 'state']))
})
BunRuntime.runMain(program)
