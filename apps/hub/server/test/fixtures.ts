import * as BunHttpServer from '@effect/platform-bun/BunHttpServer'
import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { CalendarRepo, CalendarSyncProvider, calendarSyncDisabled, seedDemoCalendar } from '@garage/calendar'
import type { GoogleOAuthClient, GoogleOAuthConfig, TokenCipher } from '@garage/calendar'
import { ChecklistRepo, seedDemoChecklists } from '@garage/checklists'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import type * as HttpClient from 'effect/http/HttpClient'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import type * as Redacted from 'effect/Redacted'

import { HubEventBus } from '../src/events.js'
import type { ExternalFeed } from '../src/feed.js'
import { externalFeedDisabled } from '../src/feed.js'
import { HouseholdRepo, seedDemoHousehold } from '../src/household.js'
import { buildHubRouter } from '../src/server.js'

export const hubTestRoutes = ({
  demoMode = true,
  databasePath = ':memory:',
  webDist = Option.none<string>(),
  mcpToken = Option.none<Redacted.Redacted<string>>(),
  feed = externalFeedDisabled,
  events = HubEventBus.layer,
  calendar,
  google,
}: {
  demoMode?: boolean
  databasePath?: string
  webDist?: Option.Option<string>
  mcpToken?: Option.Option<Redacted.Redacted<string>>
  feed?: Layer.Layer<ExternalFeed>
  events?: Layer.Layer<HubEventBus>
  calendar?: Layer.Layer<CalendarRepo>
  google?: Layer.Layer<GoogleOAuthClient | GoogleOAuthConfig | TokenCipher | HttpClient.HttpClient>
} = {}) => {
  const repos = Layer.mergeAll(calendar ?? CalendarRepo.layer, ChecklistRepo.layer, HouseholdRepo.layer).pipe(
    Layer.provide([SqliteClient.layer({ filename: databasePath }), SecureRandom.layerWebCrypto])
  )
  const seedDemo = seedDemoCalendar().pipe(Effect.andThen(seedDemoChecklists()), Effect.andThen(seedDemoHousehold()))
  const storage = Layer.effectDiscard(demoMode ? seedDemo : Effect.void).pipe(Layer.provideMerge(repos))
  const sync = google === undefined ? calendarSyncDisabled : CalendarSyncProvider.layer.pipe(Layer.provideMerge(google))
  return buildHubRouter({ demoMode, webDist, mcpToken }).pipe(
    Layer.provide(sync),
    Layer.provide([storage, feed, events, BunHttpServer.layerHttpServices])
  )
}
