import * as Effect from 'effect/Effect'

import { ExternalFeed } from './feed.js'
import type { HouseholdRepo } from './household.js'

export const hubBootstrapHandler = Effect.fn('hub.bootstrap.handler')(function* (
  demoMode: boolean,
  googleOAuthConfigured: boolean,
  household: HouseholdRepo['Service']
) {
  const feed = yield* ExternalFeed
  return () =>
    Effect.all(
      { members: household.listMembers(), settings: household.getSettings(), feeds: feed.listItems },
      { concurrency: 1 }
    ).pipe(Effect.map((metadata) => ({ ...metadata, demoMode, googleOAuthConfigured })))
})
