import * as Arr from 'effect/Array'
import * as HashSet from 'effect/HashSet'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import {
  applyMove,
  applyMoves,
  cubeKey,
  isCubeSolved,
  isWhiteLayerSolved,
  isYellowFaceSolved,
  Move,
  moveFace,
  stickerAt,
} from './cube.js'
import type { CubeState, StickerColor } from './cube.js'

export const CoachStage = Schema.Literals(['white-layer', 'yellow-face', 'final-corners', 'solved'])
export type CoachStage = typeof CoachStage.Type

export const CoachStep = Schema.Struct({
  stage: CoachStage,
  title: Schema.String,
  explanation: Schema.String,
  tip: Schema.String,
  moves: Schema.Array(Move),
})
export type CoachStep = typeof CoachStep.Type

export const SUNE_MOVES: ReadonlyArray<Move> = ['R', 'U', "R'", 'U', 'R', 'U2', "R'"]
export const T_PERM_MOVES: ReadonlyArray<Move> = [
  'R',
  'U',
  "R'",
  "U'",
  "R'",
  'F',
  'R2',
  "U'",
  "R'",
  "U'",
  'R',
  'U',
  "R'",
  "F'",
]

const U_AUF_OPTIONS: ReadonlyArray<ReadonlyArray<Move>> = [[], ['U'], ["U'"], ['U2']]

const yellowTopCount = (state: CubeState): number =>
  (state[0] === 'Y' ? 1 : 0) + (state[1] === 'Y' ? 1 : 0) + (state[2] === 'Y' ? 1 : 0) + (state[3] === 'Y' ? 1 : 0)

/**
 * Checks if a specific bottom corner matches the anchor bottom corner's expected side colors.
 * Bottom corners in clockwise order around D (looking from top):
 * - DBL: D[2]=14, B[3]=23, L[2]=18
 * - DFL: D[0]=12, L[3]=19, F[2]=10
 * - DFR: D[1]=13, F[3]=11, R[2]=6
 * - DBR: D[3]=15, R[3]=7,  B[2]=22
 */
const NEXT_SIDE_CW: Record<StickerColor, StickerColor> = {
  G: 'R',
  R: 'B',
  B: 'O',
  O: 'G',
  W: 'G',
  Y: 'G',
}

interface WhiteTargets {
  readonly f: StickerColor
  readonly l: StickerColor
  readonly b: StickerColor
  readonly r: StickerColor
}

const targetsFromFront = (front: StickerColor): WhiteTargets => {
  const l = NEXT_SIDE_CW[front]
  const b = NEXT_SIDE_CW[l]
  const r = NEXT_SIDE_CW[b]
  return { f: front, l, b, r }
}

const solvedWhiteCornerCount = (state: CubeState, targets: WhiteTargets): number => {
  const dfr = state[13] === 'W' && state[11] === targets.f && state[6] === targets.r ? 1 : 0
  const dfl = state[12] === 'W' && state[19] === targets.l && state[10] === targets.f ? 1 : 0
  const dbl = state[14] === 'W' && state[23] === targets.b && state[18] === targets.l ? 1 : 0
  const dbr = state[15] === 'W' && state[7] === targets.r && state[22] === targets.b ? 1 : 0
  return dfr + dfl + dbl + dbr
}

interface WhiteTargetMatch {
  readonly targets: WhiteTargets
  readonly solved: number
}

const bestWhiteTargets = (state: CubeState): WhiteTargetMatch => {
  const candidates: ReadonlyArray<StickerColor> = ['G', 'R', 'B', 'O']
  let best = targetsFromFront('G')
  let bestCount = -1
  for (const front of candidates) {
    const targets = targetsFromFront(front)
    const count = solvedWhiteCornerCount(state, targets)
    if (count > bestCount) {
      bestCount = count
      best = targets
    }
  }
  return { targets: best, solved: bestCount }
}

const WHITE_SEARCH_MOVES: ReadonlyArray<Move> = [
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
  'B',
  "B'",
  'B2',
]

const CLASSIC_INSERTS: ReadonlyArray<ReadonlyArray<Move>> = [
  // DFR slot (right-hand triggers)
  ['R', 'U', "R'"],
  ['U', 'R', "U'", "R'"],
  ['R', 'U2', "R'", "U'", 'R', 'U', "R'"],
  ['R', 'U', "R'", "U'", 'R', 'U', "R'"],
  // DFL slot (left-hand triggers)
  ["L'", "U'", 'L'],
  ["U'", "L'", 'U', 'L'],
  ["L'", 'U2', 'L', 'U', "L'", "U'", 'L'],
  // DBR slot
  ["R'", "U'", 'R'],
  ["U'", "R'", 'U', 'R'],
  ["R'", 'U2', 'R', 'U', "R'", "U'", 'R'],
  // DBL slot
  ['L', 'U', "L'"],
  ['U', 'L', "U'", "L'"],
  ['L', 'U2', "L'", "U'", 'L', 'U', "L'"],
]

const findWhiteImprovement = (state: CubeState): ReadonlyArray<Move> => {
  const { targets, solved } = bestWhiteTargets(state)
  const goalCount = solved + 1

  // 1. Try classic beginner corner insertions for any open bottom slot.
  for (const auf of U_AUF_OPTIONS) {
    const pre = applyMoves(state, auf)
    for (const insert of CLASSIC_INSERTS) {
      const next = applyMoves(pre, insert)
      if (isWhiteLayerSolved(next) || solvedWhiteCornerCount(next, targets) >= goalCount) {
        return [...auf, ...insert]
      }
    }
  }

  // 2. Fast pruned BFS (max depth 4, skipping consecutive same-face turns).
  interface Node {
    readonly state: CubeState
    readonly path: ReadonlyArray<Move>
  }
  const queue: Array<Node> = [{ state, path: [] }]
  let visited = HashSet.make(cubeKey(state))
  let head = 0

  while (head < queue.length) {
    const current = queue[head]
    head += 1
    if (current === undefined) {
      break
    }
    if (current.path.length >= 4) {
      continue
    }
    const lastMove = Arr.last(current.path)
    const lastFace = Option.map(lastMove, moveFace)
    for (const move of WHITE_SEARCH_MOVES) {
      if (Option.isSome(lastFace) && moveFace(move) === lastFace.value) {
        continue
      }
      const next = applyMove(current.state, move)
      const key = cubeKey(next)
      if (HashSet.has(visited, key)) {
        continue
      }
      visited = HashSet.add(visited, key)
      const nextPath = [...current.path, move]
      if (isWhiteLayerSolved(next) || solvedWhiteCornerCount(next, targets) >= goalCount) {
        return nextPath
      }
      queue.push({ state: next, path: nextPath })
    }
  }

  // 3. If the remaining white corner is trapped twisted in a bottom slot, pop it to U first.
  const popMoves: ReadonlyArray<ReadonlyArray<Move>> = [
    ['R', 'U', "R'"],
    ["L'", "U'", 'L'],
    ["R'", "U'", 'R'],
    ['L', 'U', "L'"],
  ]
  for (const pop of popMoves) {
    const popped = applyMoves(state, pop)
    if (solvedWhiteCornerCount(popped, targets) >= solved) {
      return pop
    }
  }
  return ['R', 'U', "R'"]
}

const yellowFaceStep = (state: CubeState): CoachStep => {
  const count = yellowTopCount(state)

  if (count === 1) {
    for (const auf of U_AUF_OPTIONS) {
      const aligned = applyMoves(state, auf)
      if (aligned[2] === 'Y') {
        const moves = [...auf, ...SUNE_MOVES]
        return {
          stage: 'yellow-face',
          title: 'Yellow Face: Sune (1 yellow on top)',
          explanation: 'Put the single yellow sticker in the front-left corner of the top face, then run Sune.',
          tip: "Sune is R U R' U R U2 R'. If top is not all yellow yet, one more Sune finishes it.",
          moves,
        }
      }
    }
  }

  if (count === 0) {
    for (const auf of U_AUF_OPTIONS) {
      const aligned = applyMoves(state, auf)
      if (aligned[17] === 'Y') {
        const moves = [...auf, ...SUNE_MOVES]
        return {
          stage: 'yellow-face',
          title: 'Yellow Face: Setup Sune (0 yellow on top)',
          explanation: 'Turn U until a yellow sticker points left on the front-left corner, then run Sune.',
          tip: 'Running Sune from 0 yellow stickers turns it into a 1-yellow or 2-yellow case.',
          moves,
        }
      }
    }
  }

  for (const auf of U_AUF_OPTIONS) {
    const aligned = applyMoves(state, auf)
    if (aligned[8] === 'Y') {
      const moves = [...auf, ...SUNE_MOVES]
      return {
        stage: 'yellow-face',
        title: 'Yellow Face: Setup Sune (2 yellow on top)',
        explanation: 'Turn U until a yellow sticker faces you on the front-left corner, then run Sune.',
        tip: 'Keep White on the bottom the whole time. You only need Sune to finish the yellow face.',
        moves,
      }
    }
  }

  return {
    stage: 'yellow-face',
    title: 'Yellow Face: Apply Sune',
    explanation: "Run Sune (R U R' U R U2 R') to cycle the top yellow stickers.",
    tip: 'Watch how the front-left corner stays anchored while the other three twist.',
    moves: SUNE_MOVES,
  }
}

const hasLeftHeadlights = (state: CubeState): boolean => stickerAt(state, 16) === stickerAt(state, 17)

const finalCornersStep = (state: CubeState): CoachStep => {
  // Check if a simple U turn finishes the cube.
  for (const auf of U_AUF_OPTIONS) {
    if (auf.length > 0 && isCubeSolved(applyMoves(state, auf))) {
      return {
        stage: 'final-corners',
        title: 'Final Alignment (AUF)',
        explanation: 'All top corners are in the right order — just turn the top face to match the bottom layer.',
        tip: 'You solved it! Turn U to line up the matching side colors.',
        moves: auf,
      }
    }
  }

  // Look for headlights (two matching adjacent top-layer stickers on one side) and place them on Left (L).
  for (const auf of U_AUF_OPTIONS) {
    const aligned = applyMoves(state, auf)
    if (hasLeftHeadlights(aligned)) {
      const afterPerm = applyMoves(aligned, T_PERM_MOVES)
      const finishAuf = Arr.findFirst(U_AUF_OPTIONS, (u) => isCubeSolved(applyMoves(afterPerm, u)))
      const extra = Option.getOrElse(finishAuf, () => [])
      return {
        stage: 'final-corners',
        title: 'Final Corners: Adjacent Swap (Headlights on Left)',
        explanation:
          'Put the matching pair of top side stickers (headlights) on the Left face, then swap the two right corners with T-Perm.',
        tip: 'T-Perm swaps only the front-right and back-right top corners while keeping the left pair solved.',
        moves: [...auf, ...T_PERM_MOVES, ...extra],
      }
    }
  }

  // Diagonal swap: no headlights yet. One T-Perm creates headlights!
  return {
    stage: 'final-corners',
    title: 'Final Corners: Diagonal Swap (Create Headlights)',
    explanation: 'No two adjacent top corners match yet. Run T-Perm once from any angle to create a matching pair.',
    tip: 'After this T-Perm, look for two matching stickers on the same side — those are your headlights.',
    moves: T_PERM_MOVES,
  }
}

export const getCoachStep = (state: CubeState): CoachStep => {
  if (isCubeSolved(state)) {
    return {
      stage: 'solved',
      title: 'Cube Solved!',
      explanation: 'Every face is a single solid color. Great work!',
      tip: 'Scramble again or try the Timer tab to build speed.',
      moves: [],
    }
  }

  if (!isWhiteLayerSolved(state)) {
    const { solved } = bestWhiteTargets(state)
    const moves = findWhiteImprovement(state)
    return {
      stage: 'white-layer',
      title: `Step 1: White Layer (${solved}/4 corners placed)`,
      explanation:
        'Place each white corner on the bottom face so its two side colors match the neighboring bottom corners.',
      tip: 'Keep White on the bottom (D). Place a white corner above its slot in UFR and use right-hand triggers.',
      moves,
    }
  }

  if (!isYellowFaceSolved(state)) {
    return yellowFaceStep(state)
  }

  return finalCornersStep(state)
}

export const detectStage = (state: CubeState): CoachStage => {
  if (isCubeSolved(state)) {
    return 'solved'
  }
  if (!isWhiteLayerSolved(state)) {
    return 'white-layer'
  }
  if (!isYellowFaceSolved(state)) {
    return 'yellow-face'
  }
  return 'final-corners'
}
