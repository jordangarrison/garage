import * as Schema from 'effect/Schema'

export class CubeInvalidMoveError extends Schema.TaggedError<CubeInvalidMoveError, { readonly brand: unique symbol }>()(
  'CubeInvalidMoveError',
  { token: Schema.String }
) {}

export class CubeAuthError extends Schema.TaggedError<CubeAuthError, { readonly brand: unique symbol }>()(
  'CubeAuthError',
  { reason: Schema.String },
  { httpApiStatus: 401 }
) {}

export class CubeSyncError extends Schema.TaggedError<CubeSyncError, { readonly brand: unique symbol }>()(
  'CubeSyncError',
  { message: Schema.String },
  { httpApiStatus: 500 }
) {}
