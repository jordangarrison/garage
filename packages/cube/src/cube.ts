import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Fn from 'effect/Function'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Random from 'effect/Random'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CubeInvalidMoveError } from './errors.js'

export const StickerColor = Schema.Literals(['W', 'Y', 'G', 'B', 'O', 'R'])
export type StickerColor = typeof StickerColor.Type

export const Face = Schema.Literals(['U', 'R', 'F', 'D', 'L', 'B'])
export type Face = typeof Face.Type

export const Move = Schema.Literals([
  'R',
  "R'",
  'R2',
  'U',
  "U'",
  'U2',
  'F',
  "F'",
  'F2',
  'L',
  "L'",
  'L2',
  'D',
  "D'",
  'D2',
  'B',
  "B'",
  'B2',
])
export type Move = typeof Move.Type

export const ALL_MOVES: ReadonlyArray<Move> = [
  'R',
  "R'",
  'R2',
  'U',
  "U'",
  'U2',
  'F',
  "F'",
  'F2',
  'L',
  "L'",
  'L2',
  'D',
  "D'",
  'D2',
  'B',
  "B'",
  'B2',
]

export const SCRAMBLE_MOVES: ReadonlyArray<Move> = ['R', "R'", 'R2', 'U', "U'", 'U2', 'F', "F'", 'F2']

export const CubeState = Schema.Array(StickerColor)
export type CubeState = ReadonlyArray<StickerColor>

export interface MoveInfo {
  readonly move: Move
  readonly face: Face
  readonly direction: 'cw' | 'ccw' | 'double'
  readonly label: string
  readonly hint: string
}

/**
 * Solved 2x2 cube with Yellow on Up (U), White on Down (D), Green on Front (F).
 * Indices:
 * - U: 0..3   (0:UBL, 1:UBR, 2:UFL, 3:UFR)
 * - R: 4..7   (4:UFR, 5:UBR, 6:DFR, 7:DBR)
 * - F: 8..11  (8:UFL, 9:UFR, 10:DFL, 11:DFR)
 * - D: 12..15 (12:DFL, 13:DFR, 14:DBL, 15:DBR)
 * - L: 16..19 (16:UBL, 17:UFL, 18:DBL, 19:DFL)
 * - B: 20..23 (20:UBR, 21:UBL, 22:DBR, 23:DBL)
 */
export const SOLVED_CUBE: CubeState = [
  'Y',
  'Y',
  'Y',
  'Y',
  'O',
  'O',
  'O',
  'O',
  'G',
  'G',
  'G',
  'G',
  'W',
  'W',
  'W',
  'W',
  'R',
  'R',
  'R',
  'R',
  'B',
  'B',
  'B',
  'B',
]

type Cycle4 = readonly [number, number, number, number]

const FACE_CYCLES: Record<Face, ReadonlyArray<Cycle4>> = {
  U: [
    [0, 1, 3, 2],
    [8, 16, 20, 4],
    [9, 17, 21, 5],
  ],
  D: [
    [12, 13, 15, 14],
    [10, 6, 22, 18],
    [11, 7, 23, 19],
  ],
  R: [
    [4, 5, 7, 6],
    [9, 1, 22, 13],
    [11, 3, 20, 15],
  ],
  L: [
    [16, 17, 19, 18],
    [0, 8, 12, 23],
    [2, 10, 14, 21],
  ],
  F: [
    [8, 9, 11, 10],
    [2, 4, 13, 19],
    [3, 6, 12, 17],
  ],
  B: [
    [20, 21, 23, 22],
    [1, 16, 14, 7],
    [0, 18, 15, 5],
  ],
}

const FACE_NAMES: Record<Face, string> = {
  U: 'Top (U)',
  D: 'Bottom (D)',
  R: 'Right (R)',
  L: 'Left (L)',
  F: 'Front (F)',
  B: 'Back (B)',
}

const applyCycleCw = (state: ReadonlyArray<StickerColor>, cycles: ReadonlyArray<Cycle4>): CubeState => {
  const next = [...state]
  for (const [a, b, c, d] of cycles) {
    const va = state[a]
    const vb = state[b]
    const vc = state[c]
    const vd = state[d]
    if (va !== undefined && vb !== undefined && vc !== undefined && vd !== undefined) {
      next[b] = va
      next[c] = vb
      next[d] = vc
      next[a] = vd
    }
  }
  return next
}

export const moveFace = (move: Move): Face => {
  const first = Str.slice(0, 1)(move)
  switch (first) {
    case 'U':
      return 'U'
    case 'D':
      return 'D'
    case 'R':
      return 'R'
    case 'L':
      return 'L'
    case 'F':
      return 'F'
    default:
      return 'B'
  }
}

export const moveDirection = (move: Move): 'cw' | 'ccw' | 'double' => {
  if (Str.endsWith("'")(move)) {
    return 'ccw'
  }
  if (Str.endsWith('2')(move)) {
    return 'double'
  }
  return 'cw'
}

export const describeMove = (move: Move): MoveInfo => {
  const face = moveFace(move)
  const direction = moveDirection(move)
  const dirText = Match.value(direction).pipe(
    Match.when('cw', () => 'clockwise 90°'),
    Match.when('ccw', () => 'counter-clockwise 90°'),
    Match.when('double', () => '180° half-turn'),
    Match.exhaustive
  )
  return {
    move,
    face,
    direction,
    label: `${FACE_NAMES[face]} ${dirText}`,
    hint: `Turn the ${FACE_NAMES[face]} face ${dirText} (looking directly at that face).`,
  }
}

export const applyMove: {
  (move: Move): (state: CubeState) => CubeState
  (state: CubeState, move: Move): CubeState
} = Fn.dual(2, (state: CubeState, move: Move): CubeState => {
  const cycles = FACE_CYCLES[moveFace(move)]
  const dir = moveDirection(move)
  if (dir === 'cw') {
    return applyCycleCw(state, cycles)
  }
  if (dir === 'double') {
    return applyCycleCw(applyCycleCw(state, cycles), cycles)
  }
  return applyCycleCw(applyCycleCw(applyCycleCw(state, cycles), cycles), cycles)
})

export const applyMoves: {
  (moves: ReadonlyArray<Move>): (state: CubeState) => CubeState
  (state: CubeState, moves: ReadonlyArray<Move>): CubeState
} = Fn.dual(2, (state: CubeState, moves: ReadonlyArray<Move>): CubeState =>
  Arr.reduce(moves, state, (acc, move) => applyMove(acc, move))
)

export const invertMove = (move: Move): Move => {
  const face = moveFace(move)
  const dir = moveDirection(move)
  if (dir === 'double') {
    return move
  }
  if (dir === 'cw') {
    return `${face}'`
  }
  return face
}

export const invertMoves = (moves: ReadonlyArray<Move>): ReadonlyArray<Move> => Arr.map(Arr.reverse(moves), invertMove)

export const formatMoves = (moves: ReadonlyArray<Move>): string => Arr.join(moves, ' ')

const isMoveToken = (token: string): Option.Option<Move> => Arr.findFirst(ALL_MOVES, (candidate) => candidate === token)

export const parseMoves = (input: string): Effect.Effect<ReadonlyArray<Move>, CubeInvalidMoveError> => {
  const trimmed = Str.trim(input)
  if (trimmed === '') {
    return Effect.succeed([])
  }
  const tokens = Arr.filter(Str.split(trimmed, /\s+/), (token) => token.length > 0)
  return Effect.forEach(
    tokens,
    (token) =>
      Effect.fromOption(isMoveToken(token)).pipe(
        Effect.catchTag('NoSuchElementError', () => Effect.fail(CubeInvalidMoveError.make({ token })))
      ),
    { concurrency: 1 }
  )
}

export const cubeKey = (state: CubeState): string => Arr.join(state, '')

export const stickerAt: {
  (index: number): (state: CubeState) => StickerColor
  (state: CubeState, index: number): StickerColor
} = Fn.dual(2, (state: CubeState, index: number): StickerColor => state[index] ?? 'W')

export const isFaceSolved: {
  (offset: number): (state: CubeState) => boolean
  (state: CubeState, offset: number): boolean
} = Fn.dual(2, (state: CubeState, offset: number): boolean => {
  const c0 = state[offset]
  return c0 !== undefined && state[offset + 1] === c0 && state[offset + 2] === c0 && state[offset + 3] === c0
})

export const isCubeSolved = (state: CubeState): boolean =>
  isFaceSolved(state, 0) &&
  isFaceSolved(state, 4) &&
  isFaceSolved(state, 8) &&
  isFaceSolved(state, 12) &&
  isFaceSolved(state, 16) &&
  isFaceSolved(state, 20)

export const isWhiteLayerSolved = (state: CubeState): boolean =>
  state[12] === 'W' &&
  state[13] === 'W' &&
  state[14] === 'W' &&
  state[15] === 'W' &&
  state[6] === state[7] &&
  state[10] === state[11] &&
  state[18] === state[19] &&
  state[22] === state[23]

export const isYellowFaceSolved = (state: CubeState): boolean =>
  state[0] === 'Y' && state[1] === 'Y' && state[2] === 'Y' && state[3] === 'Y'

export const generateScramble = (length = 10): Effect.Effect<ReadonlyArray<Move>> =>
  Random.nextInt.pipe(Effect.map((seed) => generateScrambleFromSeed({ seed, length })))

export const generateScrambleFromSeed = ({
  seed,
  length = 10,
}: {
  readonly seed: number
  readonly length?: number
}): ReadonlyArray<Move> => {
  const moves: Array<Move> = []
  let state = seed >>> 0 || 1
  let prevFace: Option.Option<Face> = Option.none()
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    const candidates = Arr.filter(
      SCRAMBLE_MOVES,
      (move) => Option.isNone(prevFace) || moveFace(move) !== prevFace.value
    )
    const chosen = candidates[state % candidates.length] ?? 'R'
    moves.push(chosen)
    prevFace = Option.some(moveFace(chosen))
  }
  return moves
}
