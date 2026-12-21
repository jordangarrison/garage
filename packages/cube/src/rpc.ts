import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

import { DrillId, LessonId } from './curriculum.js'
import { CubeAuthError, CubeSyncError } from './errors.js'
import { ProfileProgress } from './progress.js'

export const CubeRpcGroup = RpcGroup.make(
  Rpc.make('cube.getProgress', {
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.completeLesson', {
    payload: {
      lessonId: LessonId,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.recordDrillRep', {
    payload: {
      drillId: DrillId,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.recordSolve', {
    payload: {
      scramble: Schema.String,
      durationMs: Schema.Finite,
      dnf: Schema.Boolean,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.deleteSolve', {
    payload: {
      solveId: Schema.String,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.resetProgress', {
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  })
)
