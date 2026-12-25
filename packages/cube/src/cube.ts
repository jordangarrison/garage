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

export const INNER_MOVES = ['2R', '2U', '2F', '2L', '2D', '2B', "2R'", "2U'", "2F'", "2L'", "2D'", "2B'"] as const
export const Move = Schema.Literals([
  ...INNER_MOVES,
  '3L2',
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

export type MoveDirection = 'cw' | 'ccw' | 'double'

export interface ParsedMove {
  readonly token: string
  readonly face: Face
  readonly layerStart: number
  readonly layerEnd: number
  readonly direction: MoveDirection
}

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
  readonly direction: MoveDirection
  readonly label: string
  readonly hint: string
}

const FACE_ORDER: ReadonlyArray<Face> = ['U', 'R', 'F', 'D', 'L', 'B']
const SOLVED_FACE_COLORS: Readonly<Record<Face, StickerColor>> = {
  U: 'Y',
  R: 'O',
  F: 'G',
  D: 'W',
  L: 'R',
  B: 'B',
}

const FACE_INDEX: Readonly<Record<Face, number>> = {
  U: 0,
  R: 1,
  F: 2,
  D: 3,
  L: 4,
  B: 5,
}

const OPPOSITE_FACE: Readonly<Record<Face, Face>> = {
  U: 'D',
  D: 'U',
  R: 'L',
  L: 'R',
  F: 'B',
  B: 'F',
}

const FACE_AXIS: Readonly<Record<Face, 'x' | 'y' | 'z'>> = {
  R: 'x',
  L: 'x',
  U: 'y',
  D: 'y',
  F: 'z',
  B: 'z',
}

const FACE_NAMES: Readonly<Record<Face, string>> = {
  U: 'Top (U)',
  D: 'Bottom (D)',
  R: 'Right (R)',
  L: 'Left (L)',
  F: 'Front (F)',
  B: 'Back (B)',
}

export const cubeSize = (state: ReadonlyArray<unknown>): number => Math.round(Math.sqrt(state.length / 6))

export const solvedCube = (size: number): CubeState =>
  Arr.flatMap(FACE_ORDER, (face) => Arr.makeBy(size * size, () => SOLVED_FACE_COLORS[face]))

export const stickerIndex = ({
  size,
  face,
  row,
  col,
}: {
  readonly size: number
  readonly face: Face
  readonly row: number
  readonly col: number
}): number => FACE_INDEX[face] * size * size + row * size + col

/**
 * Solved 2x2 cube with Yellow on Up (U), White on Down (D), Green on Front (F).
 */
export const SOLVED_CUBE: CubeState = solvedCube(2)

type StripPoint = (n: number, d: number, k: number) => readonly [number, number]
interface StripSpec {
  readonly face: Face
  readonly at: StripPoint
}

/**
 * For each face, the 4 adjacent neighbor strips in clockwise order when looking
 * directly at that face, parameterized by layer depth `d` (0 = outer layer)
 * and index `k` (0..n-1) along the strip.
 */
const ADJACENT_STRIPS: Readonly<Record<Face, readonly [StripSpec, StripSpec, StripSpec, StripSpec]>> = {
  U: [
    { face: 'F', at: (_n, d, k) => [d, k] },
    { face: 'L', at: (_n, d, k) => [d, k] },
    { face: 'B', at: (_n, d, k) => [d, k] },
    { face: 'R', at: (_n, d, k) => [d, k] },
  ],
  D: [
    { face: 'F', at: (n, d, k) => [n - 1 - d, k] },
    { face: 'R', at: (n, d, k) => [n - 1 - d, k] },
    { face: 'B', at: (n, d, k) => [n - 1 - d, k] },
    { face: 'L', at: (n, d, k) => [n - 1 - d, k] },
  ],
  R: [
    { face: 'F', at: (n, d, k) => [k, n - 1 - d] },
    { face: 'U', at: (n, d, k) => [k, n - 1 - d] },
    { face: 'B', at: (n, d, k) => [n - 1 - k, d] },
    { face: 'D', at: (n, d, k) => [k, n - 1 - d] },
  ],
  L: [
    { face: 'U', at: (_n, d, k) => [k, d] },
    { face: 'F', at: (_n, d, k) => [k, d] },
    { face: 'D', at: (_n, d, k) => [k, d] },
    { face: 'B', at: (n, d, k) => [n - 1 - k, n - 1 - d] },
  ],
  F: [
    { face: 'U', at: (n, d, k) => [n - 1 - d, k] },
    { face: 'R', at: (_n, d, k) => [k, d] },
    { face: 'D', at: (n, d, k) => [d, n - 1 - k] },
    { face: 'L', at: (n, d, k) => [n - 1 - k, n - 1 - d] },
  ],
  B: [
    { face: 'U', at: (n, d, k) => [d, n - 1 - k] },
    { face: 'L', at: (_n, d, k) => [k, d] },
    { face: 'D', at: (n, d, k) => [n - 1 - d, k] },
    { face: 'R', at: (n, d, k) => [n - 1 - k, n - 1 - d] },
  ],
}

const applyLayerCw = <A>(state: ReadonlyArray<A>, size: number, face: Face, depth: number): ReadonlyArray<A> => {
  const next = [...state]
  const n = size

  // Rotate outer face CW if depth === 0; rotate opposite face CCW if depth === n - 1
  if (depth === 0) {
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const src = stickerIndex({ size: n, face, row: r, col: c })
        const dst = stickerIndex({ size: n, face, row: c, col: n - 1 - r })
        const val = state[src]
        if (val !== undefined) {
          next[dst] = val
        }
      }
    }
  } else if (depth === n - 1) {
    const opp = OPPOSITE_FACE[face]
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const src = stickerIndex({ size: n, face: opp, row: r, col: c })
        const dst = stickerIndex({ size: n, face: opp, row: n - 1 - c, col: r })
        const val = state[src]
        if (val !== undefined) {
          next[dst] = val
        }
      }
    }
  }

  const [s0, s1, s2, s3] = ADJACENT_STRIPS[face]
  for (let k = 0; k < n; k++) {
    const [r0, c0] = s0.at(n, depth, k)
    const [r1, c1] = s1.at(n, depth, k)
    const [r2, c2] = s2.at(n, depth, k)
    const [r3, c3] = s3.at(n, depth, k)
    const i0 = stickerIndex({ size: n, face: s0.face, row: r0, col: c0 })
    const i1 = stickerIndex({ size: n, face: s1.face, row: r1, col: c1 })
    const i2 = stickerIndex({ size: n, face: s2.face, row: r2, col: c2 })
    const i3 = stickerIndex({ size: n, face: s3.face, row: r3, col: c3 })
    const v0 = state[i0]
    const v1 = state[i1]
    const v2 = state[i2]
    const v3 = state[i3]
    if (v0 !== undefined && v1 !== undefined && v2 !== undefined && v3 !== undefined) {
      next[i1] = v0
      next[i2] = v1
      next[i3] = v2
      next[i0] = v3
    }
  }

  return next
}

export const moveFace = (move: Move): Face => {
  const first = Str.slice(0, 1)(Str.replace(/^[23]/, '')(move))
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

export const moveDirection = (move: string): MoveDirection => {
  if (Str.endsWith("'")(move)) {
    return 'ccw'
  }
  if (Str.endsWith('2')(move)) {
    return 'double'
  }
  return 'cw'
}

export const parseMoveToken = (token: string): Option.Option<ParsedMove> => {
  const trimmed = Str.trim(token)
  if (trimmed === '') {
    return Option.none()
  }
  const direction = moveDirection(trimmed)
  const core = direction === 'cw' ? trimmed : Str.slice(0, -1)(trimmed)

  if (core === 'M') {
    return Option.some({ token: trimmed, face: 'L', layerStart: 1, layerEnd: 1, direction })
  }
  if (core === 'E') {
    return Option.some({ token: trimmed, face: 'D', layerStart: 1, layerEnd: 1, direction })
  }
  if (core === 'S') {
    return Option.some({ token: trimmed, face: 'F', layerStart: 1, layerEnd: 1, direction })
  }

  if (Str.startsWith('2')(core) || core === '3L') {
    const face = Str.slice(1)(core)
    const depth = core === '3L' ? 2 : 1
    return Schema.is(Face)(face)
      ? Option.some({ token: trimmed, face, layerStart: depth, layerEnd: depth, direction })
      : Option.none()
  }
  const wide = Str.endsWith('w')(core)
  const faceStr = wide ? Str.slice(0, -1)(core) : core
  if (!Schema.is(Face)(faceStr)) {
    return Option.none()
  }
  return Option.some({
    token: trimmed,
    face: faceStr,
    layerStart: 0,
    layerEnd: wide ? 1 : 0,
    direction,
  })
}

export const applyParsedMove: {
  (parsed: ParsedMove): (state: CubeState) => CubeState
  (state: CubeState, parsed: ParsedMove): CubeState
} = Fn.dual(2, (state: CubeState, parsed: ParsedMove): CubeState => {
  const size = cubeSize(state)
  const turns = Match.value(parsed.direction).pipe(
    Match.when('cw', () => 1),
    Match.when('double', () => 2),
    Match.when('ccw', () => 3),
    Match.exhaustive
  )
  let current = state
  for (let t = 0; t < turns; t++) {
    for (let d = parsed.layerStart; d <= parsed.layerEnd && d < size; d++) {
      current = applyLayerCw(current, size, parsed.face, d)
    }
  }
  return current
})

export const describeMove = (move: Move): MoveInfo => {
  const face = moveFace(move)
  const direction = moveDirection(move)
  const layer = Str.startsWith('2')(move) ? 'second layer from ' : ''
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
    label: move === '3L2' ? 'Middle slice · 180°' : `${layer}${FACE_NAMES[face]} ${dirText}`,
    hint:
      move === '3L2'
        ? 'Turn only the middle vertical slice halfway (180°).'
        : `Turn the ${layer}${FACE_NAMES[face]} face ${dirText} (looking directly at that face).`,
  }
}

export const moveDepth = (move: Move) => (move === '3L2' ? 2 : Number(Str.startsWith('2')(move)))

// Map each source sticker to its new position with the same turns as the renderer.
export const stickerDestinations = ({
  size,
  moves,
}: {
  readonly size: number
  readonly moves: ReadonlyArray<Move>
}) => {
  let indices: ReadonlyArray<number> = Arr.range(0, 6 * size * size - 1)
  for (const move of moves) {
    const direction = moveDirection(move)
    const count = { cw: 1, double: 2, ccw: 3 }[direction]
    for (let i = 0; i < count; i++) {
      indices = applyLayerCw(indices, size, moveFace(move), moveDepth(move))
    }
  }
  const destinations: Array<number> = []
  for (const [target, source] of indices.entries()) {
    destinations[source] = target
  }
  return destinations
}

export const applyMove: {
  (move: Move): (state: CubeState) => CubeState
  (state: CubeState, move: Move): CubeState
} = Fn.dual(2, (state: CubeState, move: Move): CubeState =>
  applyParsedMove(state, {
    token: move,
    face: moveFace(move),
    layerStart: moveDepth(move),
    layerEnd: moveDepth(move),
    direction: moveDirection(move),
  })
)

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
  if (moveDepth(move) === 1) {
    return Option.getOrElse(
      Arr.findFirst(INNER_MOVES, (m) => moveFace(m) === face && moveDirection(m) !== dir),
      () => move
    )
  }
  if (dir === 'cw') {
    return `${face}'`
  }
  return face
}

export const invertMoves = (moves: ReadonlyArray<Move>): ReadonlyArray<Move> => Arr.map(Arr.reverse(moves), invertMove)

export const formatMoves = (moves: ReadonlyArray<Move>): string => Arr.join(moves, ' ')

const isMoveToken = (token: string): Option.Option<Move> =>
  Arr.findFirst([...ALL_MOVES, ...INNER_MOVES, '3L2'] as const, (candidate) => candidate === token)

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
  const faceLen = Math.max(1, Math.floor(state.length / 6))
  const c0 = state[offset]
  if (c0 === undefined) {
    return false
  }
  for (let i = 1; i < faceLen; i++) {
    if (state[offset + i] !== c0) {
      return false
    }
  }
  return true
})

export const isCubeSolved = (state: CubeState): boolean => {
  const faceLen = Math.max(1, Math.floor(state.length / 6))
  return (
    isFaceSolved(state, 0) &&
    isFaceSolved(state, faceLen) &&
    isFaceSolved(state, faceLen * 2) &&
    isFaceSolved(state, faceLen * 3) &&
    isFaceSolved(state, faceLen * 4) &&
    isFaceSolved(state, faceLen * 5)
  )
}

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
  pool = SCRAMBLE_MOVES,
}: {
  readonly seed: number
  readonly length?: number
  readonly pool?: ReadonlyArray<Move>
}): ReadonlyArray<Move> => {
  const moves: Array<Move> = []
  let state = seed >>> 0 || 1
  let currentAxis: Option.Option<'x' | 'y' | 'z'> = Option.none()
  let usedOnAxis: Array<Face> = []

  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    const candidates = Arr.filter(pool, (move) => {
      const f = moveFace(move)
      const axis = FACE_AXIS[f]
      if (Option.isSome(currentAxis) && currentAxis.value === axis) {
        return !Arr.contains(usedOnAxis, f)
      }
      return true
    })
    const chosen = candidates[state % candidates.length] ?? 'R'
    const chosenFace = moveFace(chosen)
    const chosenAxis = FACE_AXIS[chosenFace]
    if (Option.isSome(currentAxis) && currentAxis.value === chosenAxis) {
      usedOnAxis.push(chosenFace)
    } else {
      currentAxis = Option.some(chosenAxis)
      usedOnAxis = [chosenFace]
    }
    moves.push(chosen)
  }
  return moves
}
