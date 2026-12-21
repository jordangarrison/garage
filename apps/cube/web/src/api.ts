import { Command } from '@effect/ui'
import { AuthStatus, CubeRpcGroup, DrillId, LessonId, ProfileProgress } from '@garage/cube'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as Schema from 'effect/Schema'

import { CubeWebApiError } from './errors.js'

const ErrorBody = Schema.Struct({
  error: Schema.optional(Schema.String),
})

const mapErr = (label: string) => (cause: unknown) => {
  const detail =
    typeof cause === 'object' && cause !== null && 'message' in cause && typeof cause.message === 'string'
      ? cause.message
      : label
  return CubeWebApiError.make({ message: detail })
}

export class CubeWebApi extends Context.Service<CubeWebApi>()('@garage/cube-web/api/CubeWebApi', {
  make: Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    const rpc = yield* RpcClient.make(CubeRpcGroup, { flatten: true })

    const authStatus = http
      .get('/api/auth/status')
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(AuthStatus)),
        Effect.mapError(mapErr('Could not check sync status')),
        Effect.withSpan('cubeWeb.authStatus')
      )

    const connectSync = (payload: { readonly syncCode: string; readonly pin: string }) =>
      HttpClientRequest.post('/api/auth/connect').pipe(
        HttpClientRequest.bodyJsonUnsafe(payload),
        http.execute,
        Effect.flatMap((response) =>
          response.status >= 200 && response.status < 300
            ? HttpClientResponse.schemaBodyJson(AuthStatus)(response)
            : HttpClientResponse.schemaBodyJson(ErrorBody)(response).pipe(
                Effect.flatMap((body) =>
                  Effect.fail(CubeWebApiError.make({ message: body.error ?? 'Could not connect sync profile' }))
                )
              )
        ),
        Effect.mapError(mapErr('Could not connect sync profile')),
        Effect.withSpan('cubeWeb.connectSync')
      )

    const disconnectSync = http
      .post('/api/auth/logout')
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(AuthStatus)),
        Effect.mapError(mapErr('Could not disconnect sync profile')),
        Effect.withSpan('cubeWeb.disconnectSync')
      )

    return {
      authStatus,
      connectSync,
      disconnectSync,
      getProgress: rpc('cube.getProgress', undefined).pipe(
        Effect.mapError(mapErr('Could not load progress')),
        Effect.withSpan('cubeWeb.getProgress')
      ),
      completeLesson: (lessonId: LessonId) =>
        rpc('cube.completeLesson', { lessonId }).pipe(
          Effect.mapError(mapErr('Could not save lesson')),
          Effect.withSpan('cubeWeb.completeLesson')
        ),
      recordDrillRep: (drillId: DrillId) =>
        rpc('cube.recordDrillRep', { drillId }).pipe(
          Effect.mapError(mapErr('Could not save drill rep')),
          Effect.withSpan('cubeWeb.recordDrillRep')
        ),
      recordSolve: (payload: { readonly scramble: string; readonly durationMs: number; readonly dnf: boolean }) =>
        rpc('cube.recordSolve', payload).pipe(
          Effect.mapError(mapErr('Could not save solve')),
          Effect.withSpan('cubeWeb.recordSolve')
        ),
      deleteSolve: (solveId: string) =>
        rpc('cube.deleteSolve', { solveId }).pipe(
          Effect.mapError(mapErr('Could not delete solve')),
          Effect.withSpan('cubeWeb.deleteSolve')
        ),
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export class LoadSyncSession extends Command.Service<LoadSyncSession>()('cube/LoadSyncSession', {
  args: {},
  success: Schema.Struct({
    auth: AuthStatus,
    progress: Schema.NullOr(ProfileProgress),
  }),
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) => () =>
        Effect.gen(function* () {
          const auth = yield* api.authStatus
          if (!auth.authenticated) {
            return { auth, progress: null }
          }
          const progress = yield* api.getProgress
          return { auth, progress }
        })
    )
  )
}

export class ConnectSyncProfile extends Command.Service<ConnectSyncProfile>()('cube/ConnectSyncProfile', {
  args: {
    syncCode: Schema.String,
    pin: Schema.String,
  },
  success: Schema.Struct({
    auth: AuthStatus,
    progress: ProfileProgress,
  }),
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) => (payload) =>
        Effect.gen(function* () {
          const auth = yield* api.connectSync(payload)
          const progress = yield* api.getProgress
          return { auth, progress }
        })
    )
  )
}

export class DisconnectSyncProfile extends Command.Service<DisconnectSyncProfile>()('cube/DisconnectSyncProfile', {
  args: {},
  success: AuthStatus,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(Effect.map(CubeWebApi, (api) => () => api.disconnectSync))
}

export class SyncCompleteLesson extends Command.Service<SyncCompleteLesson>()('cube/SyncCompleteLesson', {
  args: { lessonId: LessonId },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) =>
        ({ lessonId }) =>
          api.completeLesson(lessonId)
    )
  )
}

export class SyncRecordDrillRep extends Command.Service<SyncRecordDrillRep>()('cube/SyncRecordDrillRep', {
  args: { drillId: DrillId },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) =>
        ({ drillId }) =>
          api.recordDrillRep(drillId)
    )
  )
}

export class SyncRecordSolve extends Command.Service<SyncRecordSolve>()('cube/SyncRecordSolve', {
  args: {
    scramble: Schema.String,
    durationMs: Schema.Finite,
    dnf: Schema.Boolean,
  },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(Effect.map(CubeWebApi, (api) => (payload) => api.recordSolve(payload)))
}

export class SyncDeleteSolve extends Command.Service<SyncDeleteSolve>()('cube/SyncDeleteSolve', {
  args: { solveId: Schema.String },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) =>
        ({ solveId }) =>
          api.deleteSolve(solveId)
    )
  )
}

export const CubeCommandsLayer = Layer.mergeAll(
  LoadSyncSession.layer,
  ConnectSyncProfile.layer,
  DisconnectSyncProfile.layer,
  SyncCompleteLesson.layer,
  SyncRecordDrillRep.layer,
  SyncRecordSolve.layer,
  SyncDeleteSolve.layer
)
