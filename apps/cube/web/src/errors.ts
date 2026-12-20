import * as Schema from 'effect/Schema'

export class CubeWebApiError extends Schema.TaggedError<CubeWebApiError, { readonly brand: unique symbol }>()(
  'CubeWebApiError',
  { message: Schema.String }
) {}
