import * as Schema from 'effect/Schema'

export class CalendarNotFoundError extends Schema.TaggedError<
  CalendarNotFoundError,
  { readonly brand: unique symbol }
>()('CalendarNotFoundError', { message: Schema.String }, { httpApiStatus: 404 }) {}

export class CalendarValidationError extends Schema.TaggedError<
  CalendarValidationError,
  { readonly brand: unique symbol }
>()('CalendarValidationError', { message: Schema.String }, { httpApiStatus: 400 }) {}

export class CalendarReadOnlyError extends Schema.TaggedError<
  CalendarReadOnlyError,
  { readonly brand: unique symbol }
>()('CalendarReadOnlyError', { message: Schema.String }, { httpApiStatus: 403 }) {}

export class CalendarRepoError extends Schema.TaggedError<CalendarRepoError, { readonly brand: unique symbol }>()(
  'CalendarRepoError',
  { message: Schema.String },
  { httpApiStatus: 500 }
) {}

export class CalendarSyncError extends Schema.TaggedError<CalendarSyncError, { readonly brand: unique symbol }>()(
  'CalendarSyncError',
  { message: Schema.String },
  { httpApiStatus: 502 }
) {}

// Provider failures can contain authentication data. Do not attach them to public RPC errors.
export const googleError = (message: string) => () => CalendarSyncError.make({ message })

export class CalendarCryptoError extends Schema.TaggedError<CalendarCryptoError, { readonly brand: unique symbol }>()(
  'CalendarCryptoError',
  { message: Schema.String }
) {}
