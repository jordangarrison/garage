import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'

export const ExternalFeedItem = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Schema.NonEmptyString,
  url: Schema.optionalKey(Schema.NonEmptyString),
})

interface ExternalFeedService {
  readonly listItems: Effect.Effect<ReadonlyArray<typeof ExternalFeedItem.Type>>
}

export class ExternalFeed extends Context.Service<ExternalFeed, ExternalFeedService>()(
  '@garage/hub-server/feed/ExternalFeed'
) {}

export const externalFeedDisabled = Layer.succeed(ExternalFeed, {
  listItems: Effect.succeed([]),
})
