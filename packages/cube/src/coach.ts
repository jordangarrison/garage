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

export const REDUCTION_STAGES = ['centers', 'bars', 'wings', 'parity'] as const
export const STAGES_3X3 = [
  'white-cross',
  'white-corners',
  'middle-edges',
  'yellow-cross',
  'yellow-top',
  'position-corners',
  'position-edges',
] as const

export const CoachStage = Schema.Literals([
  ...REDUCTION_STAGES,
  ...STAGES_3X3,
  'white-layer',
  'yellow-face',
  'final-corners',
  'solved',
])
export type CoachStage = typeof CoachStage.Type

export const CoachPatternId = Schema.Literals([
  ...REDUCTION_STAGES,
  ...STAGES_3X3,
  'white-anchor',
  'white-facing-side-r',
  'white-facing-side-f',
  'white-facing-up',
  'white-trapped-bottom',
  'oll-sune',
  'oll-antisune',
  'oll-h',
  'oll-pi',
  'oll-u',
  'oll-t',
  'oll-l',
  'pll-auf',
  'pll-adjacent',
  'pll-diagonal',
  'solved',
])
export type CoachPatternId = typeof CoachPatternId.Type

export const CoachStep = Schema.Struct({
  stage: CoachStage,
  patternId: CoachPatternId,
  patternName: Schema.String,
  whatISee: Schema.String,
  algorithmName: Schema.String,
  whyThisWorks: Schema.String,
  protects: Schema.String,
  setupMoveCount: Schema.Finite,
  highlightIndices: Schema.Array(Schema.Finite),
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

const TOP_LAYER_INDICES: ReadonlyArray<number> = [0, 1, 2, 3, 4, 5, 8, 9, 16, 17, 20, 21]

const CORNER_INDICES: ReadonlyArray<readonly [number, number, number]> = [
  [0, 16, 21], // UBL
  [1, 20, 5], // UBR
  [2, 8, 17], // UFL
  [3, 4, 9], // UFR
  [12, 19, 10], // DFL
  [13, 11, 6], // DFR
  [14, 23, 18], // DBL
  [15, 7, 22], // DBR
]

const HEADLIGHT_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [8, 9], // F
  [4, 5], // R
  [20, 21], // B
  [16, 17], // L
]

const yellowTopCount = (state: CubeState): number =>
  (state[0] === 'Y' ? 1 : 0) + (state[1] === 'Y' ? 1 : 0) + (state[2] === 'Y' ? 1 : 0) + (state[3] === 'Y' ? 1 : 0)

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
  ['R', 'U', "R'"],
  ['U', 'R', "U'", "R'"],
  ['R', 'U2', "R'", "U'", 'R', 'U', "R'"],
  ['R', 'U', "R'", "U'", 'R', 'U', "R'"],
  ["L'", "U'", 'L'],
  ["U'", "L'", 'U', 'L'],
  ["L'", 'U2', 'L', 'U', "L'", "U'", 'L'],
  ["R'", "U'", 'R'],
  ["U'", "R'", 'U', 'R'],
  ["R'", 'U2', 'R', 'U', "R'", "U'", 'R'],
  ['L', 'U', "L'"],
  ['U', 'L', "U'", "L'"],
  ['L', 'U2', "L'", "U'", 'L', 'U', "L'"],
]

const findWhiteImprovement = (state: CubeState): ReadonlyArray<Move> => {
  const { targets, solved } = bestWhiteTargets(state)
  const goalCount = solved + 1

  for (const auf of U_AUF_OPTIONS) {
    const pre = applyMoves(state, auf)
    for (const insert of CLASSIC_INSERTS) {
      const next = applyMoves(pre, insert)
      if (isWhiteLayerSolved(next) || solvedWhiteCornerCount(next, targets) >= goalCount) {
        return [...auf, ...insert]
      }
    }
  }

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

const findMovingWhiteCorner = (
  state: CubeState,
  after: CubeState
): Option.Option<readonly [number, number, number]> => {
  // Prefer a white corner on the top layer whose position changes after applying moves.
  const topCorner = Arr.findFirst(CORNER_INDICES, ([a, b, c]) => {
    const hasWhite = state[a] === 'W' || state[b] === 'W' || state[c] === 'W'
    const isTop = a < 4
    const changed = state[a] !== after[a] || state[b] !== after[b] || state[c] !== after[c]
    return hasWhite && isTop && changed
  })
  if (Option.isSome(topCorner)) {
    return topCorner
  }
  return Arr.findFirst(CORNER_INDICES, ([a, b, c]) => {
    const hasWhite = state[a] === 'W' || state[b] === 'W' || state[c] === 'W'
    const changed = state[a] !== after[a] || state[b] !== after[b] || state[c] !== after[c]
    return hasWhite && changed
  })
}

const whiteLayerStep = (state: CubeState): CoachStep => {
  const { solved } = bestWhiteTargets(state)
  const moves = findWhiteImprovement(state)
  const after = applyMoves(state, moves)
  const movingCorner = findMovingWhiteCorner(state, after)
  const highlightIndices = Option.match(movingCorner, {
    onNone: () => Arr.empty<number>(),
    onSome: ([a, b, c]) => [a, b, c],
  })
  const firstMove = Arr.head(moves)
  const setupMoveCount = Option.isSome(firstMove) && moveFace(firstMove.value) === 'U' && moves.length > 1 ? 1 : 0

  if (solved === 0) {
    return {
      stage: 'white-layer',
      patternId: 'white-anchor',
      patternName: 'First White Corner',
      whatISee:
        'No white corner is locked on the bottom yet. We place one white corner first to anchor the color ring.',
      algorithmName: 'Anchor White Corner',
      whyThisWorks: 'Sets your first bottom white corner so the other 3 white corners can match its side colors.',
      protects: 'Nothing to protect yet — free to place.',
      setupMoveCount,
      highlightIndices,
      title: 'Step 1: White Layer (0/4 corners placed)',
      explanation: 'Place your first white corner on the bottom face to start the bottom layer.',
      tip: 'Keep White on the bottom (D). Every remaining white corner will match the side colors of this first corner.',
      moves,
    }
  }

  const cornerInfo = Option.match(movingCorner, {
    onNone: () => ({
      patternId: 'white-trapped-bottom' as const,
      patternName: 'Place White Corner',
      whatISee: 'Your next white corner needs to move into its matching bottom slot.',
      algorithmName: 'Corner Insert',
      whyThisWorks: 'Moves the white corner into its bottom slot with matching side colors.',
      protects: 'Already-placed white corners stay locked.',
    }),
    onSome: ([a, b, c]) => {
      if (a >= 12) {
        return {
          patternId: 'white-trapped-bottom' as const,
          patternName: 'Trapped in Bottom',
          whatISee: 'Your next white corner is stuck in the bottom layer (wrong slot or twisted).',
          algorithmName: 'Pop to Top',
          whyThisWorks: 'Lifts the trapped white corner up to the top layer so we can aim and insert it cleanly.',
          protects: 'Other solved white corners stay untouched.',
        }
      }
      if (state[a] === 'W') {
        return {
          patternId: 'white-facing-up' as const,
          patternName: 'White Facing Up',
          whatISee: 'A white corner sits on the top layer with White pointing straight up.',
          algorithmName: 'Flip & Insert',
          whyThisWorks: 'Turns the corner sideways first, then drops White onto the bottom with matching side colors.',
          protects: 'Already-placed white corners stay locked.',
        }
      }
      const whiteIdx = state[b] === 'W' ? b : c
      const onLeftOrRight = (whiteIdx >= 4 && whiteIdx <= 7) || (whiteIdx >= 16 && whiteIdx <= 19)
      if (onLeftOrRight) {
        return {
          patternId: 'white-facing-side-r' as const,
          patternName: 'White Facing Side',
          whatISee: 'A white corner sits on the top layer with White facing the left or right side.',
          algorithmName: 'Corner Insert',
          whyThisWorks: 'Drops this white corner straight into its bottom slot with matching side colors.',
          protects: 'Already-placed white corners stay locked.',
        }
      }
      return {
        patternId: 'white-facing-side-f' as const,
        patternName: 'White Facing Front/Back',
        whatISee: 'A white corner sits on the top layer with White facing front or back.',
        algorithmName: 'Corner Insert',
        whyThisWorks: 'Swings the white corner into its bottom slot while lining up its side colors.',
        protects: 'Already-placed white corners stay locked.',
      }
    },
  })

  return {
    stage: 'white-layer',
    ...cornerInfo,
    setupMoveCount,
    highlightIndices,
    title: `Step 1: White Layer (${solved}/4 corners placed)`,
    explanation: cornerInfo.whatISee,
    tip: cornerInfo.whyThisWorks,
    moves,
  }
}

const topYellowIndices = (state: CubeState): ReadonlyArray<number> =>
  Arr.filter(TOP_LAYER_INDICES, (index) => state[index] === 'Y')

const yellowFaceStep = (state: CubeState): CoachStep => {
  const count = yellowTopCount(state)
  const highlightIndices = topYellowIndices(state)

  if (count === 1) {
    for (const auf of U_AUF_OPTIONS) {
      const aligned = applyMoves(state, auf)
      if (aligned[2] === 'Y') {
        const isSune = aligned[9] === 'Y'
        const moves = [...auf, ...SUNE_MOVES]
        return {
          stage: 'yellow-face',
          patternId: isSune ? 'oll-sune' : 'oll-antisune',
          patternName: isSune ? 'Sune (1 Yellow)' : 'Anti-Sune (1 Yellow)',
          whatISee: isSune
            ? '1 yellow on top, and the front-right yellow faces you. Hold the top yellow in front-left so Sune finishes Yellow in one shot.'
            : '1 yellow on top, and the front-right yellow faces right (mirror of Sune). Hold the top yellow in front-left — 1 Sune turns this into Sune.',
          algorithmName: 'Sune',
          whyThisWorks: isSune
            ? 'Twists the 3 non-yellow top corners at once to finish the Yellow face.'
            : 'Twists those 3 corners into the Sune pattern so one more Sune finishes Yellow.',
          protects: 'Keeps your entire White bottom layer intact.',
          setupMoveCount: auf.length,
          highlightIndices,
          title: isSune ? 'Yellow Face: Sune (1 yellow on top)' : 'Yellow Face: Anti-Sune (1 yellow on top)',
          explanation: 'Put the single yellow sticker in the front-left corner of the top face, then run Sune.',
          tip: "Sune is R U R' U R U2 R'. You only need this one algorithm for all 7 Yellow Face cases.",
          moves,
        }
      }
    }
  }

  if (count === 0) {
    for (const auf of U_AUF_OPTIONS) {
      const aligned = applyMoves(state, auf)
      if (aligned[17] === 'Y') {
        const isH = aligned[16] === 'Y' && aligned[4] === 'Y' && aligned[5] === 'Y'
        const moves = [...auf, ...SUNE_MOVES]
        return {
          stage: 'yellow-face',
          patternId: isH ? 'oll-h' : 'oll-pi',
          patternName: isH ? 'H · Double Headlights (0 Yellow)' : 'Pi · Headlights + Split (0 Yellow)',
          whatISee: isH
            ? '0 yellow on top, with 2 pairs of yellow headlights on opposite sides. Put yellow on the front-left side (L) so Sune brings yellows onto top.'
            : '0 yellow on top: 1 pair of yellow headlights and 2 yellows pointing outward. Aim a yellow onto the front-left side (L), then run Sune.',
          algorithmName: 'Sune',
          whyThisWorks: 'Cycles the top yellow stickers closer to Sune without needing a second algorithm.',
          protects: 'Keeps your entire White bottom layer intact.',
          setupMoveCount: auf.length,
          highlightIndices,
          title: isH ? 'Yellow Face: H Pattern (0 yellow on top)' : 'Yellow Face: Pi Pattern (0 yellow on top)',
          explanation: 'Turn U until a yellow sticker points left on the front-left corner, then run Sune.',
          tip: 'Running Sune from 0 yellow stickers converts it into a 1-yellow or 2-yellow case.',
          moves,
        }
      }
    }
  }

  for (const auf of U_AUF_OPTIONS) {
    const aligned = applyMoves(state, auf)
    if (aligned[8] === 'Y') {
      const isBowtie = (aligned[0] === 'Y' && aligned[3] === 'Y') || (aligned[1] === 'Y' && aligned[2] === 'Y')
      const isU = !isBowtie && aligned[9] === 'Y'
      const patternId = isBowtie ? 'oll-l' : isU ? 'oll-u' : 'oll-t'
      const patternName = isBowtie
        ? 'L · Bowtie (2 Yellow)'
        : isU
          ? 'U · Headlights (2 Yellow)'
          : 'T · Chameleon (2 Yellow)'
      const whatISee = isBowtie
        ? '2 diagonal yellow stickers on top (bowtie shape). Aim the front-left yellow at you so Sune turns this into a 1-yellow case.'
        : isU
          ? '2 yellow stickers side-by-side on top, with yellow headlights facing you. Aim the front-left yellow at you, then run Sune.'
          : '2 yellow stickers side-by-side on top, with the other 2 pointing away from each other. Aim the front-left yellow at you, then run Sune.'
      const moves = [...auf, ...SUNE_MOVES]
      return {
        stage: 'yellow-face',
        patternId,
        patternName,
        whatISee,
        algorithmName: 'Sune',
        whyThisWorks: 'Cycles the top yellows into a 1-yellow Sune case without learning extra algorithms.',
        protects: 'Keeps your entire White bottom layer intact.',
        setupMoveCount: auf.length,
        highlightIndices,
        title: `Yellow Face: ${patternName}`,
        explanation: 'Turn U until a yellow sticker faces you on the front-left corner, then run Sune.',
        tip: 'Keep White on the bottom the whole time. You only need Sune to finish the yellow face.',
        moves,
      }
    }
  }

  return {
    stage: 'yellow-face',
    patternId: 'oll-sune',
    patternName: 'Yellow OLL',
    whatISee: 'Yellow stickers need one more Sune cycle to face up.',
    algorithmName: 'Sune',
    whyThisWorks: 'Twists the top corners toward all-Yellow.',
    protects: 'Keeps your entire White bottom layer intact.',
    setupMoveCount: 0,
    highlightIndices,
    title: 'Yellow Face: Apply Sune',
    explanation: "Run Sune (R U R' U R U2 R') to cycle the top yellow stickers.",
    tip: 'Watch how the front-left corner stays anchored while the other three twist.',
    moves: SUNE_MOVES,
  }
}

const hasLeftHeadlights = (state: CubeState): boolean => stickerAt(state, 16) === stickerAt(state, 17)

const findHeadlightIndices = (state: CubeState): ReadonlyArray<number> => {
  const pair = Arr.findFirst(HEADLIGHT_PAIRS, ([a, b]) => stickerAt(state, a) === stickerAt(state, b))
  return Option.match(pair, {
    onNone: () => Arr.empty<number>(),
    onSome: ([a, b]) => [a, b],
  })
}

const finalCornersStep = (state: CubeState): CoachStep => {
  for (const auf of U_AUF_OPTIONS) {
    if (auf.length > 0 && isCubeSolved(applyMoves(state, auf))) {
      return {
        stage: 'final-corners',
        patternId: 'pll-auf',
        patternName: 'Final Alignment (AUF)',
        whatISee: 'All 4 top corners are already in the right order. Turn the top face to match the bottom colors.',
        algorithmName: 'Top Turn (AUF)',
        whyThisWorks: 'Lines up the solved top ring with the matching bottom colors.',
        protects: 'Every corner stays in its solved order.',
        setupMoveCount: 0,
        highlightIndices: [],
        title: 'Final Alignment (AUF)',
        explanation: 'All top corners are in the right order — just turn the top face to match the bottom layer.',
        tip: 'You solved it! Turn U to line up the matching side colors.',
        moves: auf,
      }
    }
  }

  for (const auf of U_AUF_OPTIONS) {
    const aligned = applyMoves(state, auf)
    if (hasLeftHeadlights(aligned)) {
      const afterPerm = applyMoves(aligned, T_PERM_MOVES)
      const finishAuf = Arr.findFirst(U_AUF_OPTIONS, (u) => isCubeSolved(applyMoves(afterPerm, u)))
      const extra = Option.getOrElse(finishAuf, () => [])
      return {
        stage: 'final-corners',
        patternId: 'pll-adjacent',
        patternName: 'Headlights (Adjacent Swap)',
        whatISee:
          'Found headlights: 2 matching side stickers on one top edge. Put headlights on the Left so T-Perm swaps only the 2 right corners.',
        algorithmName: 'T-Perm',
        whyThisWorks: 'Swaps the front-right and back-right top corners into their home spots.',
        protects: 'Keeps the Left headlights, Yellow top, and White bottom solved.',
        setupMoveCount: auf.length,
        highlightIndices: findHeadlightIndices(state),
        title: 'Final Corners: Adjacent Swap (Headlights on Left)',
        explanation:
          'Put the matching pair of top side stickers (headlights) on the Left face, then swap the two right corners with T-Perm.',
        tip: 'T-Perm swaps only the front-right and back-right top corners while keeping the left pair solved.',
        moves: [...auf, ...T_PERM_MOVES, ...extra],
      }
    }
  }

  return {
    stage: 'final-corners',
    patternId: 'pll-diagonal',
    patternName: 'No Headlights (Diagonal Swap)',
    whatISee:
      'No matching side pair on top — 2 opposite corners need a diagonal swap. Run T-Perm once from any angle to create headlights.',
    algorithmName: 'T-Perm',
    whyThisWorks: 'Swaps 2 adjacent corners, which guarantees a pair of headlights appears next.',
    protects: 'Keeps both Yellow top and White bottom faces solved.',
    setupMoveCount: 0,
    highlightIndices: [],
    title: 'Final Corners: Diagonal Swap (Create Headlights)',
    explanation: 'No two adjacent top corners match yet. Run T-Perm once from any angle to create a matching pair.',
    tip: 'After this T-Perm, look for two matching stickers on the same side — those are your headlights.',
    moves: T_PERM_MOVES,
  }
}

export const SOLVED_STEP: CoachStep = {
  stage: 'solved',
  patternId: 'solved',
  patternName: 'Solved',
  whatISee: 'Every face is a single solid color.',
  algorithmName: 'Complete',
  whyThisWorks: 'Every piece is in its home position and oriented.',
  protects: 'All 6 faces solved.',
  setupMoveCount: 0,
  highlightIndices: [],
  title: 'Cube Solved!',
  explanation: 'Every face is a single solid color. Great work!',
  tip: 'Scramble again or try the Timer tab to build speed.',
  moves: [],
}

export const getCoachStep = (state: CubeState): CoachStep => {
  if (isCubeSolved(state)) {
    return SOLVED_STEP
  }

  if (!isWhiteLayerSolved(state)) {
    return whiteLayerStep(state)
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
