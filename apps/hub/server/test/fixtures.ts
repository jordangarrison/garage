import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { CalendarRepo, calendarSyncDisabled, seedDemoCalendar } from '@garage/calendar'
import { ChecklistRepo, seedDemoChecklists } from '@garage/checklists'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'

import { HubEventBus } from '../src/events.js'
import type { ExternalFeed } from '../src/feed.js'
import { externalFeedDisabled } from '../src/feed.js'
import { HouseholdRepo, seedDemoHousehold } from '../src/household.js'
import { buildHubRouter } from '../src/server.js'

export const hubTestRoutes = ({
  demoMode = true,
  databasePath = ':memory:',
  webDist = Option.none<string>(),
  feed = externalFeedDisabled,
  events = HubEventBus.layer,
}: {
  demoMode?: boolean
  databasePath?: string
  webDist?: Option.Option<string>
  feed?: Layer.Layer<ExternalFeed>
  events?: Layer.Layer<HubEventBus>
} = {}) => {
  const repos = Layer.mergeAll(CalendarRepo.layer, ChecklistRepo.layer, HouseholdRepo.layer).pipe(
    Layer.provide([SqliteClient.layer({ filename: databasePath }), SecureRandom.layerWebCrypto])
  )
  const seedDemo = seedDemoCalendar().pipe(Effect.andThen(seedDemoChecklists()), Effect.andThen(seedDemoHousehold()))
  const storage = Layer.effectDiscard(demoMode ? seedDemo : Effect.void).pipe(Layer.provideMerge(repos))
  return buildHubRouter({ demoMode, webDist }).pipe(
    Layer.provide([storage, calendarSyncDisabled, feed, events, BunHttpServer.layerHttpServices])
  )
}
