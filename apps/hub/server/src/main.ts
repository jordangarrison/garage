import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as BunRuntime from '@effect/platform-bun/BunRuntime'
import * as BunServices from '@effect/platform-bun/BunServices'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import {
  CalendarRepo,
  CalendarSyncProvider,
  calendarSyncDisabled,
  googleCalendarAccessTokenLayer,
  seedDemoCalendar,
} from '@garage/calendar'
import { ChecklistRepo, seedDemoChecklists } from '@garage/checklists'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as Str from 'effect/String'

import { hubConfig } from './config.js'
import { HubEventBus } from './events.js'
import { externalFeedDisabled } from './feed.js'
import { HouseholdRepo, seedDemoHousehold } from './household.js'
import { buildHubRouter } from './server.js'

const app = Effect.gen(function* () {
  const { host, port, databasePath, demoMode, webDist, googleAccessToken } = yield* hubConfig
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
  const sync = Option.match(googleAccessToken, {
    onNone: () => calendarSyncDisabled,
    onSome: (accessToken) =>
      CalendarSyncProvider.layer.pipe(
        Layer.provide([FetchHttpClient.layer, googleCalendarAccessTokenLayer({ accessToken })])
      ),
  })
  const routes = buildHubRouter({ demoMode, webDist })
  const server = HttpRouter.serve(routes, { disableListenLog: true }).pipe(
    Layer.provide([
      storage,
      sync,
      externalFeedDisabled,
      HubEventBus.layer,
      BunHttpServer.layer({ hostname: host, port }),
    ])
  )
  const urlHost = Str.includes(':')(host) && !Str.startsWith('[')(host) ? `[${host}]` : host
  const startupLog = Effect.logInfo('Hub listening').pipe(Effect.annotateLogs({ url: `http://${urlHost}:${port}` }))

  return startupLog.pipe(Layer.effectDiscard, Layer.provide(server))
}).pipe(Layer.unwrap, Layer.provide(BunServices.layer))

const program = Layer.launch(app)
BunRuntime.runMain(program)
