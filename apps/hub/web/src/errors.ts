import * as Schema from 'effect/Schema'

export class HubApiError extends Schema.TaggedError<HubApiError, { readonly brand: unique symbol }>()('HubApiError', {
  message: Schema.String,
}) {}
