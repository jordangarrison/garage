import * as Schema from 'effect/Schema'

import { REDUCTION_STAGES, STAGES_3X3, SUNE_MOVES, T_PERM_MOVES } from './coach.js'
import { applyMoves, invertMoves, SOLVED_CUBE } from './cube.js'
import type { CubeState, Move } from './cube.js'

export const LessonId = Schema.Literals([
  ...REDUCTION_STAGES,
  ...STAGES_3X3,
  'notation',
  'white-layer',
  'yellow-face',
  'final-corners',
])
export type LessonId = typeof LessonId.Type

export const DrillId = Schema.Literals([
  ...REDUCTION_STAGES,
  ...STAGES_3X3,
  'left-middle',
  'reverse-cycle',
  'right-trigger',
  'left-trigger',
  'sune',
  't-perm',
])
export type DrillId = typeof DrillId.Type

export interface Lesson {
  readonly id: LessonId
  readonly stepNumber: number
  readonly title: string
  readonly subtitle: string
  readonly goal: string
  readonly keyRule: string
  readonly algorithmName: string
  readonly moves: ReadonlyArray<Move>
  readonly demoStart: CubeState
}

export interface AlgorithmDrill {
  readonly id: DrillId
  readonly name: string
  readonly category: string
  readonly description: string
  readonly moves: ReadonlyArray<Move>
  readonly targetReps: number
}

const RIGHT_TRIGGER: ReadonlyArray<Move> = ['R', 'U', "R'", "U'"]
const LEFT_TRIGGER: ReadonlyArray<Move> = ["L'", "U'", 'L', 'U']
const WHITE_INSERT_DEMO: ReadonlyArray<Move> = ['R', 'U', "R'"]

export const LESSONS: ReadonlyArray<Lesson> = [
  {
    id: 'notation',
    stepNumber: 0,
    title: 'Cube Notation & Triggers',
    subtitle: 'Read R, U, F and master the 4-move Right Trigger',
    goal: "Learn how each letter turns a face clockwise, an apostrophe (') turns it counter-clockwise, and 2 means a half-turn.",
    keyRule: "Do the Right Trigger (R U R' U') 6 times from solved and the cube returns to solved!",
    algorithmName: 'Right Trigger (Sexy Move)',
    moves: RIGHT_TRIGGER,
    demoStart: SOLVED_CUBE,
  },
  {
    id: 'white-layer',
    stepNumber: 1,
    title: 'Step 1: White Layer',
    subtitle: 'Solve the bottom white face with matching side colors',
    goal: 'Hold White on the bottom (D). Place each white corner above its matching slot in the front-right (UFR) and drop it in.',
    keyRule: 'Match the side colors around the bottom ring — not just the white stickers.',
    algorithmName: 'White Corner Insert',
    moves: WHITE_INSERT_DEMO,
    demoStart: applyMoves(SOLVED_CUBE, invertMoves(WHITE_INSERT_DEMO)),
  },
  {
    id: 'yellow-face',
    stepNumber: 2,
    title: 'Step 2: Yellow Face (OLL)',
    subtitle: 'Flip all 4 yellow stickers onto the top face using only Sune',
    goal: 'Orient all 4 top stickers to Yellow without disturbing the White layer underneath.',
    keyRule:
      '1 yellow on top → put it in front-left. 0 yellow → yellow on left. 2 yellow → yellow on front-left. Then run Sune!',
    algorithmName: 'Sune',
    moves: SUNE_MOVES,
    demoStart: applyMoves(SOLVED_CUBE, invertMoves(SUNE_MOVES)),
  },
  {
    id: 'final-corners',
    stepNumber: 3,
    title: 'Step 3: Permute Last Layer',
    subtitle: 'Swap the final yellow corners into their home spots',
    goal: 'Find two matching side stickers on the top layer (headlights), hold them on the Left face, and swap the two right corners.',
    keyRule: 'No headlights yet? Run T-Perm once from any angle and headlights will appear.',
    algorithmName: 'T-Perm (Corner Swap)',
    moves: T_PERM_MOVES,
    demoStart: applyMoves(SOLVED_CUBE, invertMoves(T_PERM_MOVES)),
  },
]

export const DRILLS: ReadonlyArray<AlgorithmDrill> = [
  {
    id: 'right-trigger',
    name: 'Right Trigger',
    category: 'Foundation',
    description: 'The core 4-move fingertrick used for White Layer insertions.',
    moves: RIGHT_TRIGGER,
    targetReps: 6,
  },
  {
    id: 'left-trigger',
    name: 'Left Trigger',
    category: 'Foundation',
    description: 'Mirror of the Right Trigger for left-hand corner insertions.',
    moves: LEFT_TRIGGER,
    targetReps: 6,
  },
  {
    id: 'sune',
    name: 'Sune (Yellow OLL)',
    category: 'Step 2',
    description: 'The single algorithm that solves every 2x2 Yellow Face case.',
    moves: SUNE_MOVES,
    targetReps: 5,
  },
  {
    id: 't-perm',
    name: 'T-Perm (Corner Swap)',
    category: 'Step 3',
    description: 'Swaps the two top-right corners to finish the 2x2.',
    moves: T_PERM_MOVES,
    targetReps: 5,
  },
  {
    id: 'white-corners',
    name: 'White corner insert',
    category: 'Step 1',
    description:
      'Find the white corner above its slot. Lift the right side, turn the top, then lower the corner into its slot. Check both side colors.',
    moves: WHITE_INSERT_DEMO,
    targetReps: 5,
  },
]
