import { Command, Subscription } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { PlannerApi, SnapshotTag } from './api.js'

export class InvalidateSnapshot extends Command.Service<InvalidateSnapshot>()('planner/InvalidateSnapshot', {
  args: {},
  success: Schema.Void,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

export const plannerUpdates = <Msg>(changed: Msg) =>
  Subscription.make(
    'planner/updates',
    Stream.unwrap(Effect.map(PlannerApi, (api) => api.subscribe)).pipe(
      // The socket reconnects, but a new stream request is needed after interruption.
      Stream.catch(() => Stream.empty),
      Stream.repeat(Schedule.spaced('1 second')),
      Stream.as(changed)
    )
  )
