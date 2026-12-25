import type * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { detectStage, getCoachStep } from './coach.js'
import type { CoachStep } from './coach.js'
import { coach3, detect3, stages3, lessons3, drills3 } from './coach3.js'
import { ALL_MOVES, SCRAMBLE_MOVES } from './cube.js'
import type { CubeState, Move } from './cube.js'
import { DRILLS, LESSONS } from './curriculum.js'
import type { AlgorithmDrill, Lesson } from './curriculum.js'
import { validate3 } from './pieces3.js'
import { reductionPuzzle } from './reduction.js'
import { autoFillRemainingColor, validateCubeState } from './validate.js'
import type { CubeValidation, PaintColor } from './validate.js'

export const PuzzleId = Schema.Literals(['2x2', '3x3', '4x4', '5x5'])
export type PuzzleId = typeof PuzzleId.Type

export interface PuzzleValidator {
  readonly validate: (state: CubeState) => CubeValidation
  readonly autoFill: (stickers: ReadonlyArray<PaintColor>) => Option.Option<ReadonlyArray<PaintColor>>
}

export interface PuzzleCoach {
  readonly stages: ReadonlyArray<{ readonly id: string; readonly label: string }>
  readonly detectStage: (state: CubeState) => string
  readonly getStep: (state: CubeState) => CoachStep
}

export interface PuzzleCurriculum {
  readonly lessons: ReadonlyArray<Lesson>
  readonly drills: ReadonlyArray<AlgorithmDrill>
}

export interface PuzzleSpec {
  readonly id: PuzzleId
  readonly size: number
  readonly label: string
  readonly scrambleLength: number
  readonly scrambleMoves: ReadonlyArray<Move>
  readonly allowedMoves: ReadonlyArray<Move>
  readonly validator: PuzzleValidator
  readonly coach: PuzzleCoach
  readonly curriculum: PuzzleCurriculum
}

export const PUZZLE_2X2: PuzzleSpec = {
  id: '2x2',
  size: 2,
  label: '2×2 Pocket Cube',
  scrambleLength: 10,
  scrambleMoves: SCRAMBLE_MOVES,
  allowedMoves: ALL_MOVES,
  validator: {
    validate: validateCubeState,
    autoFill: autoFillRemainingColor,
  },
  coach: {
    stages: [
      { id: 'white-layer', label: '1. White Layer' },
      { id: 'yellow-face', label: '2. Yellow Face' },
      { id: 'final-corners', label: '3. Final Corners' },
    ],
    detectStage,
    getStep: getCoachStep,
  },
  curriculum: {
    lessons: LESSONS,
    drills: DRILLS,
  },
}

export const PUZZLE_3X3: PuzzleSpec = {
  id: '3x3',
  size: 3,
  label: '3×3 Cube',
  scrambleLength: 20,
  scrambleMoves: ALL_MOVES,
  allowedMoves: ALL_MOVES,
  validator: { validate: validate3, autoFill: autoFillRemainingColor },
  coach: { stages: stages3, detectStage: detect3, getStep: coach3 },
  curriculum: { lessons: lessons3, drills: drills3 },
}
export const PUZZLE_4X4 = reductionPuzzle(4)
export const PUZZLE_5X5 = reductionPuzzle(5)

export const PUZZLES: Readonly<Record<PuzzleId, PuzzleSpec>> = {
  '2x2': PUZZLE_2X2,
  '3x3': PUZZLE_3X3,
  '4x4': PUZZLE_4X4,
  '5x5': PUZZLE_5X5,
}
