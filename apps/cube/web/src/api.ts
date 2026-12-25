import { Command } from '@effect/ui'
import {
  GuidedSolve,
  CubeState,
  AuthStatus,
  CubeRpcGroup,
  DrillId,
  LessonId,
  ProfileProgress,
  PuzzleId,
} from '@garage/cube'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CubeWebApiError } from './errors.js'

export const PuzzleProgress = Schema.Struct({
  '2x2': ProfileProgress,
  '3x3': ProfileProgress,
  '4x4': ProfileProgress,
  '5x5': ProfileProgress,
})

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
      saveGuidedSolve: (puzzleId: PuzzleId, solve: GuidedSolve) =>
        rpc('cube.saveGuidedSolve', { puzzleId, solve }).pipe(
          Effect.as(null),
          Effect.mapError(mapErr('Could not save guided solve')),
          Effect.withSpan('cubeWeb.saveGuidedSolve')
        ),
      loadGuidedSolve: (puzzleId: PuzzleId) =>
        rpc('cube.getProgress', { puzzleId }).pipe(
          Effect.mapBoth({ onSuccess: (p) => p.guidedSolve ?? null, onFailure: mapErr('Could not load guided solve') }),
          Effect.withSpan('cubeWeb.loadGuidedSolve')
        ),
      getProgress: Effect.all(
        {
          '2x2': rpc('cube.getProgress', { puzzleId: '2x2' }),
          '3x3': rpc('cube.getProgress', { puzzleId: '3x3' }),
          '4x4': rpc('cube.getProgress', { puzzleId: '4x4' }),
          '5x5': rpc('cube.getProgress', { puzzleId: '5x5' }),
        },
        { concurrency: 2 }
      ).pipe(Effect.mapError(mapErr('Could not load progress')), Effect.withSpan('cubeWeb.getProgress')),
      completeLesson: (puzzleId: PuzzleId, lessonId: LessonId) =>
        rpc('cube.completeLesson', { puzzleId, lessonId }).pipe(
          Effect.mapError(mapErr('Could not save lesson')),
          Effect.withSpan('cubeWeb.completeLesson')
        ),
      recordDrillRep: (puzzleId: PuzzleId, drillId: DrillId) =>
        rpc('cube.recordDrillRep', { puzzleId, drillId }).pipe(
          Effect.mapError(mapErr('Could not save drill rep')),
          Effect.withSpan('cubeWeb.recordDrillRep')
        ),
      recordSolve: (payload: {
        readonly puzzleId: PuzzleId
        readonly scramble: string
        readonly durationMs: number
        readonly dnf: boolean
      }) =>
        rpc('cube.recordSolve', payload).pipe(
          Effect.mapError(mapErr('Could not save solve')),
          Effect.withSpan('cubeWeb.recordSolve')
        ),
      deleteSolve: (puzzleId: PuzzleId, solveId: string) =>
        rpc('cube.deleteSolve', { puzzleId, solveId }).pipe(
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
    progress: Schema.NullOr(PuzzleProgress),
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
    progress: PuzzleProgress,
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
  args: { puzzleId: PuzzleId, lessonId: LessonId },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) =>
        ({ puzzleId, lessonId }) =>
          api.completeLesson(puzzleId, lessonId)
    )
  )
}

export class SyncRecordDrillRep extends Command.Service<SyncRecordDrillRep>()('cube/SyncRecordDrillRep', {
  args: { puzzleId: PuzzleId, drillId: DrillId },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) =>
        ({ puzzleId, drillId }) =>
          api.recordDrillRep(puzzleId, drillId)
    )
  )
}

export class SyncRecordSolve extends Command.Service<SyncRecordSolve>()('cube/SyncRecordSolve', {
  args: {
    puzzleId: PuzzleId,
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
  args: { puzzleId: PuzzleId, solveId: Schema.String },
  success: ProfileProgress,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CubeWebApi,
      (api) =>
        ({ puzzleId, solveId }) =>
          api.deleteSolve(puzzleId, solveId)
    )
  )
}

const SavedPosition = Schema.NullOr(GuidedSolve)
const bookmarkJson = Schema.fromJsonString(GuidedSolve)

const localBookmark = Effect.fn('cubeWeb.localBookmark')(
  function* (puzzleId: PuzzleId, solve: typeof SavedPosition.Type) {
    const key = `cube-coach:bookmark:${puzzleId}`
    if (solve !== null) {
      const value = yield* Schema.encodeEffect(bookmarkJson)(solve)
      yield* Effect.try({ try: () => localStorage.setItem(key, value), catch: mapErr('Could not save position') })
      return Option.none<GuidedSolve>()
    }
    const stored = yield* Effect.try({ try: () => localStorage.getItem(key), catch: mapErr('Could not read position') })
    if (stored === null) {
      return Option.none<GuidedSolve>()
    }
    if (Str.startsWith('{')(stored)) {
      return yield* Schema.decodeEffect(bookmarkJson)(stored).pipe(Effect.asSome)
    }
    // Original bookmarks stored only the sticker colors.
    const cube = yield* Schema.decodeUnknownEffect(CubeState)(Array.from(stored))
    return Option.some(
      GuidedSolve.make({
        cube,
        history: [],
        cursor: 0,
        algorithm: [],
        painting: null,
        rotX: -26,
        rotY: -36,
        showNet: false,
      })
    )
  },
  Effect.mapBoth({ onSuccess: Option.getOrNull, onFailure: mapErr('Could not access saved position') })
)

export class SolveBookmark extends Command.Service<SolveBookmark>()('cube/SolveBookmark', {
  args: { puzzleId: PuzzleId, cloud: Schema.Boolean, solve: SavedPosition },
  success: SavedPosition,
  error: CubeWebApiError,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.map(CubeWebApi, (api) => ({ puzzleId, cloud, solve }) => {
      if (!cloud) {
        return localBookmark(puzzleId, solve)
      }
      return solve === null ? api.loadGuidedSolve(puzzleId) : api.saveGuidedSolve(puzzleId, solve)
    })
  )
}

export const CubeCommandsLayer = Layer.mergeAll(
  SolveBookmark.layer,
  LoadSyncSession.layer,
  ConnectSyncProfile.layer,
  DisconnectSyncProfile.layer,
  SyncCompleteLesson.layer,
  SyncRecordDrillRep.layer,
  SyncRecordSolve.layer,
  SyncDeleteSolve.layer
)
