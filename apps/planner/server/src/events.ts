import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

export const PlannerChangeEvent = Schema.Struct({ scope: Schema.Literal('planner') })
type PlannerChangeEvent = typeof PlannerChangeEvent.Type

export class PlannerEventBus extends Context.Service<PlannerEventBus>()(
  '@garage/planner-server/events/PlannerEventBus',
  {
    make: Effect.gen(function* () {
      const events = yield* Effect.acquireRelease(PubSub.unbounded<PlannerChangeEvent>(), PubSub.shutdown)
      return {
        publish: PubSub.publish(events, PlannerChangeEvent.make({ scope: 'planner' })).pipe(
          Effect.asVoid,
          Effect.withSpan('planner.events.publish')
        ),
        subscribe: PubSub.subscribe(events).pipe(
          Effect.map(Stream.fromSubscription),
          Effect.withSpan('planner.events.subscribe')
        ),
      }
    }),
  }
) {
  static readonly layer = Layer.effect(this, this.make)
}
