import * as Schema from 'effect/Schema'

export class HouseholdRepoError extends Schema.TaggedError<HouseholdRepoError, { readonly brand: unique symbol }>()(
  'HouseholdRepoError',
  { message: Schema.String }
) {}

export class HouseholdValidationError extends Schema.TaggedError<
  HouseholdValidationError,
  { readonly brand: unique symbol }
>()('HouseholdValidationError', { message: Schema.String }) {}

export class HouseholdNotFoundError extends Schema.TaggedError<
  HouseholdNotFoundError,
  { readonly brand: unique symbol }
>()('HouseholdNotFoundError', { message: Schema.String }) {}
