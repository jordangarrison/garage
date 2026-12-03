import * as Schema from 'effect/Schema'

export class ChecklistNotFoundError extends Schema.TaggedError<
  ChecklistNotFoundError,
  { readonly brand: unique symbol }
>()('ChecklistNotFoundError', { message: Schema.String }, { httpApiStatus: 404 }) {}

export class ChecklistRepoError extends Schema.TaggedError<ChecklistRepoError, { readonly brand: unique symbol }>()(
  'ChecklistRepoError',
  { message: Schema.String },
  { httpApiStatus: 500 }
) {}

export class ChecklistValidationError extends Schema.TaggedError<
  ChecklistValidationError,
  { readonly brand: unique symbol }
>()('ChecklistValidationError', { message: Schema.String }, { httpApiStatus: 400 }) {}
