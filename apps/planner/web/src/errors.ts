import * as Schema from 'effect/Schema'

export class PlannerApiError extends Schema.TaggedError<PlannerApiError, { readonly brand: unique symbol }>()(
  'PlannerApiError',
  { message: Schema.String }
) {}
