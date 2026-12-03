import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

export const HubChangeEvent = Schema.Struct({
  scope: Schema.Literals(['calendar', 'dayNote', 'checklists', 'household']),
  atMs: Schema.Int,
})
export type HubChangeEvent = typeof HubChangeEvent.Type

export class HubEventBus extends Context.Service<HubEventBus>()('@garage/hub-server/events/HubEventBus', {
  make: Effect.gen(function* () {
    const events = yield* Effect.acquireRelease(PubSub.unbounded<HubChangeEvent>(), PubSub.shutdown)
    return {
      publish: Effect.fn('hub.events.publish')(function* (scope: HubChangeEvent['scope']) {
        const atMs = yield* Clock.currentTimeMillis
        yield* PubSub.publish(events, { scope, atMs })
      }),
      subscribe: PubSub.subscribe(events).pipe(
        Effect.map(Stream.fromSubscription),
        Effect.withSpan('hub.events.subscribe')
      ),
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}
