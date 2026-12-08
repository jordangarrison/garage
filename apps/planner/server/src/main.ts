import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as BunRuntime from '@effect/platform-bun/BunRuntime'
import * as BunServices from '@effect/platform-bun/BunServices'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { CalendarRepo, seedDemoCalendar } from '@garage/calendar'
import { PlannerRepo, seedDemoPlanner } from '@garage/planner'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'

import { CalendarEventReader } from './calendar-reader.js'
import { plannerConfig } from './config.js'
import { PlannerEventBus } from './events.js'
import { buildPlannerRouter } from './server.js'

const app = Effect.gen(function* () {
  const { host, port, databasePath, calendarUrl, calendarDatabasePath, demoMode, webDist } = yield* plannerConfig
  if (databasePath !== ':memory:') {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(path.dirname(databasePath), { recursive: true })
  }

  const plannerSqlite = SqliteClient.layer({ filename: databasePath })
  const plannerRepo = PlannerRepo.layer.pipe(Layer.provide(plannerSqlite))
  const plannerStorage = Layer.effectDiscard(demoMode ? seedDemoPlanner() : Effect.void).pipe(
    Layer.provideMerge(plannerRepo)
  )
  const calendar = Option.match(calendarUrl, {
    onSome: (url) => CalendarEventReader.fromRpcUrl(url).pipe(Layer.provide(FetchHttpClient.layer)),
    onNone: () => {
      const calendarSqlite = Option.isSome(calendarDatabasePath)
        ? SqliteClient.layer({ filename: calendarDatabasePath.value })
        : plannerSqlite
      const seedCalendar = Layer.effectDiscard(
        demoMode && Option.isNone(calendarDatabasePath) ? seedDemoCalendar() : Effect.void
      )
      const calendarRepo = CalendarRepo.layer.pipe(Layer.provide(calendarSqlite))
      const calendarStorage = seedCalendar.pipe(Layer.provideMerge(calendarRepo))
      return CalendarEventReader.fromLocalRepo.pipe(Layer.provide(calendarStorage))
    },
  })
  const storage = Layer.merge(plannerStorage, calendar).pipe(Layer.provide(SecureRandom.layerWebCrypto))

  return HttpRouter.serve(buildPlannerRouter({ demoMode, webDist })).pipe(
    Layer.provide([BunHttpServer.layer({ hostname: host, port }), storage, PlannerEventBus.layer])
  )
}).pipe(Layer.unwrap, Layer.provide(BunServices.layer))

app.pipe(Layer.launch, BunRuntime.runMain)
