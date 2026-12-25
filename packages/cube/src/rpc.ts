import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

import { DrillId, LessonId } from './curriculum.js'
import { CubeAuthError, CubeSyncError } from './errors.js'
import { GuidedSolve, ProfileProgress } from './progress.js'
import { PuzzleId } from './puzzle.js'

export const CubeRpcGroup = RpcGroup.make(
  Rpc.make('cube.getProgress', {
    payload: {
      puzzleId: Schema.optional(PuzzleId),
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.saveGuidedSolve', {
    payload: { puzzleId: PuzzleId, solve: GuidedSolve },
    success: Schema.Void,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.completeLesson', {
    payload: {
      puzzleId: Schema.optional(PuzzleId),
      lessonId: LessonId,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.recordDrillRep', {
    payload: {
      puzzleId: Schema.optional(PuzzleId),
      drillId: DrillId,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.recordSolve', {
    payload: {
      puzzleId: Schema.optional(PuzzleId),
      scramble: Schema.String,
      durationMs: Schema.Finite,
      dnf: Schema.Boolean,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.deleteSolve', {
    payload: {
      puzzleId: Schema.optional(PuzzleId),
      solveId: Schema.String,
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  }),
  Rpc.make('cube.resetProgress', {
    payload: {
      puzzleId: Schema.optional(PuzzleId),
    },
    success: ProfileProgress,
    error: Schema.Union([CubeAuthError, CubeSyncError]),
  })
)
