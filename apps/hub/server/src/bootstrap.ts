import { demoMembers } from '@garage/calendar'
import * as Effect from 'effect/Effect'

import { ExternalFeed } from './feed.js'

export const hubBootstrapHandler = Effect.fn('hub.bootstrap.handler')(function* (demoMode: boolean) {
  const feed = yield* ExternalFeed
  const members = demoMode ? demoMembers : []
  return () => feed.listItems.pipe(Effect.map((feeds) => ({ members, demoMode, feeds })))
})
