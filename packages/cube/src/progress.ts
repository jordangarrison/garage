import * as Arr from 'effect/Array'
import * as Fn from 'effect/Function'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CubeState, Move, applyMove, solvedCube } from './cube.js'
import { LessonId } from './curriculum.js'
import type { DrillId } from './curriculum.js'
import type { PuzzleSpec } from './puzzle.js'
import { PaintColor } from './validate.js'

export const SolveRecord = Schema.Struct({
  id: Schema.String,
  scramble: Schema.String,
  durationMs: Schema.Finite,
  createdAtMs: Schema.Finite,
  dnf: Schema.Boolean,
})
export type SolveRecord = typeof SolveRecord.Type

export const DrillCounts = Schema.Struct({
  'right-trigger': Schema.Finite,
  'left-trigger': Schema.Finite,
  sune: Schema.Finite,
  centers: Schema.optionalKey(Schema.Finite),
  bars: Schema.optionalKey(Schema.Finite),
  wings: Schema.optionalKey(Schema.Finite),
  parity: Schema.optionalKey(Schema.Finite),
  'white-cross': Schema.optionalKey(Schema.Finite),
  'white-corners': Schema.optionalKey(Schema.Finite),
  'left-middle': Schema.optionalKey(Schema.Finite),
  'reverse-cycle': Schema.optionalKey(Schema.Finite),
  'middle-edges': Schema.optionalKey(Schema.Finite),
  'yellow-cross': Schema.optionalKey(Schema.Finite),
  'yellow-top': Schema.optionalKey(Schema.Finite),
  'position-corners': Schema.optionalKey(Schema.Finite),
  'position-edges': Schema.optionalKey(Schema.Finite),
  't-perm': Schema.Finite,
})
export type DrillCounts = typeof DrillCounts.Type

export const GuidedSolve = Schema.Struct({
  cube: CubeState.check(Schema.isMaxLength(150)),
  history: Schema.Array(Move).check(Schema.isMaxLength(10_000)),
  algorithm: Schema.Array(Move).check(Schema.isMaxLength(128)),
  cursor: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 128 })),
  painting: Schema.NullOr(
    Schema.Struct({
      stickers: Schema.Array(PaintColor).check(Schema.isMaxLength(150)),
      position: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 149 })),
    })
  ),
  rotX: Schema.Finite,
  rotY: Schema.Finite,
  showNet: Schema.Boolean,
})
export type GuidedSolve = typeof GuidedSolve.Type

export const validGuidedSolve = ({ puzzle, solve }: { readonly puzzle: PuzzleSpec; readonly solve: GuidedSolve }) => {
  const { cube, history, algorithm, cursor, painting } = solve
  const cells = puzzle.size ** 2
  if (cube.length !== 6 * cells || cursor > history.length || cursor > algorithm.length) {
    return false
  }
  if (!Arr.every([...history, ...algorithm], (move) => Arr.contains(puzzle.allowedMoves, move))) {
    return false
  }
  if (!Arr.every(Arr.take(algorithm, cursor), (move, i) => move === history[history.length - cursor + i])) {
    return false
  }
  if (painting !== null) {
    const fixed = cells % 2 === 1
    if (painting.stickers.length !== cube.length || painting.position >= cube.length - (fixed ? 6 : 0)) {
      return false
    }
    if (
      fixed &&
      !Arr.every(
        solvedCube(puzzle.size),
        (color, i) => i % cells !== Math.floor(cells / 2) || painting.stickers[i] === color
      )
    ) {
      return false
    }
  }
  // A 5×5 center-bar cycle can pause between the two middle half turns.
  const normalized = puzzle.size === 5 && cube[12] === 'W' ? applyMove(cube, '3L2') : cube
  return puzzle.validator.validate(normalized).valid
}

export const ProfileProgress = Schema.Struct({
  guidedSolve: Schema.optionalKey(GuidedSolve),
  completedLessons: Schema.Array(LessonId),
  drillReps: DrillCounts,
  solves: Schema.Array(SolveRecord),
  updatedAtMs: Schema.Finite,
})
export type ProfileProgress = typeof ProfileProgress.Type

export const AuthStatus = Schema.Struct({
  syncCode: Schema.String,
  authenticated: Schema.Boolean,
  hasPin: Schema.Boolean,
})
export type AuthStatus = typeof AuthStatus.Type

export const defaultProgress = (nowMs = 0): ProfileProgress => ({
  completedLessons: [],
  drillReps: {
    'right-trigger': 0,
    'left-trigger': 0,
    sune: 0,
    't-perm': 0,
  },
  solves: [],
  updatedAtMs: nowMs,
})

export const markLessonComplete: {
  (lessonId: LessonId, nowMs: number): (progress: ProfileProgress) => ProfileProgress
  (progress: ProfileProgress, lessonId: LessonId, nowMs: number): ProfileProgress
} = Fn.dual(3, (progress: ProfileProgress, lessonId: LessonId, nowMs: number): ProfileProgress => ({
  ...progress,
  completedLessons: Arr.contains(progress.completedLessons, lessonId)
    ? progress.completedLessons
    : [...progress.completedLessons, lessonId],
  updatedAtMs: nowMs,
}))

export const incrementDrillRep: {
  (drillId: DrillId, nowMs: number): (progress: ProfileProgress) => ProfileProgress
  (progress: ProfileProgress, drillId: DrillId, nowMs: number): ProfileProgress
} = Fn.dual(3, (progress: ProfileProgress, drillId: DrillId, nowMs: number): ProfileProgress => ({
  ...progress,
  drillReps: {
    ...progress.drillReps,
    [drillId]: (progress.drillReps[drillId] ?? 0) + 1,
  },
  updatedAtMs: nowMs,
}))

export const MAX_SAVED_SOLVES = 100

export const appendSolve: {
  (solve: SolveRecord, nowMs: number): (progress: ProfileProgress) => ProfileProgress
  (progress: ProfileProgress, solve: SolveRecord, nowMs: number): ProfileProgress
} = Fn.dual(3, (progress: ProfileProgress, solve: SolveRecord, nowMs: number): ProfileProgress => ({
  ...progress,
  solves: Arr.take([solve, ...progress.solves], MAX_SAVED_SOLVES),
  updatedAtMs: nowMs,
}))

export const removeSolve: {
  (solveId: string, nowMs: number): (progress: ProfileProgress) => ProfileProgress
  (progress: ProfileProgress, solveId: string, nowMs: number): ProfileProgress
} = Fn.dual(3, (progress: ProfileProgress, solveId: string, nowMs: number): ProfileProgress => ({
  ...progress,
  solves: Arr.filter(progress.solves, (s) => s.id !== solveId),
  updatedAtMs: nowMs,
}))

export const bestSolveMs = (solves: ReadonlyArray<SolveRecord>): Option.Option<number> => {
  const valid = Arr.filter(solves, (s) => !s.dnf)
  if (valid.length === 0) {
    return Option.none()
  }
  return Arr.reduce(valid, Option.none<number>(), (best, solve) =>
    Option.match(best, {
      onNone: () => Option.some(solve.durationMs),
      onSome: (current) => Option.some(Math.min(current, solve.durationMs)),
    })
  )
}

export const meanSolveMs = (solves: ReadonlyArray<SolveRecord>): Option.Option<number> => {
  const valid = Arr.filter(solves, (s) => !s.dnf)
  if (valid.length === 0) {
    return Option.none()
  }
  const total = Arr.reduce(valid, 0, (acc, s) => acc + s.durationMs)
  return Option.some(Math.round(total / valid.length))
}

export const ao5Ms = (solves: ReadonlyArray<SolveRecord>): Option.Option<number> => {
  if (solves.length < 5) {
    return Option.none()
  }
  const recent = Arr.take(solves, 5)
  const dnfs = Arr.filter(recent, (s) => s.dnf).length
  if (dnfs > 1) {
    return Option.none()
  }
  const times = Arr.map(recent, (s) => (s.dnf ? Number.POSITIVE_INFINITY : s.durationMs))
  const sorted = [...times].sort((a, b) => a - b)
  const middle = Arr.take(Arr.drop(sorted, 1), 3)
  const total = Arr.reduce(middle, 0, (acc, value) => acc + value)
  return Option.some(Math.round(total / 3))
}

export const formatDurationMs = (ms: number): string => {
  const totalSeconds = ms / 1000
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(2)}s`
  }
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = Str.padStart(5, '0')((totalSeconds % 60).toFixed(2))
  return `${minutes}:${seconds}`
}
