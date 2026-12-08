import * as Schema from 'effect/Schema'

export class PlannerNotFoundError extends Schema.TaggedError<PlannerNotFoundError, { readonly brand: unique symbol }>()(
  'PlannerNotFoundError',
  { message: Schema.String },
  { httpApiStatus: 404 }
) {}

export class PlannerRepoError extends Schema.TaggedError<PlannerRepoError, { readonly brand: unique symbol }>()(
  'PlannerRepoError',
  { message: Schema.String },
  { httpApiStatus: 500 }
) {}

export class PlannerValidationError extends Schema.TaggedError<
  PlannerValidationError,
  { readonly brand: unique symbol }
>()('PlannerValidationError', { message: Schema.String }, { httpApiStatus: 400 }) {}
