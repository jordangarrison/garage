import * as Arr from 'effect/Array'
import * as HashSet from 'effect/HashSet'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { SOLVED_STEP, SUNE_MOVES, T_PERM_MOVES } from './coach.js'
import type { CoachStep } from './coach.js'
import { applyMoves, cubeKey, invertMoves, moveDirection, moveFace } from './cube.js'
import type { CubeState, Face, Move } from './cube.js'
import {
  bottomCorners,
  bottomEdges,
  corners,
  edges,
  matches,
  middleEdges,
  pieceColors,
  solved3,
  topCorners,
  topEdges,
} from './pieces3.js'
import type { Piece } from './pieces3.js'
import { COLOR_NAMES } from './validate.js'

type Sequence = ReadonlyArray<Move>
const rightInsert: Sequence = ['U', 'R', "U'", "R'", "U'", "F'", 'U', 'F']
const leftInsert: Sequence = ["U'", "L'", 'U', 'L', 'U', 'F', "U'", "F'"]
const yellowCross: Sequence = ['F', 'R', 'U', "R'", "U'", "F'"]
const cycleEdges: Sequence = ['R', "U'", 'R', 'U', 'R', 'U', 'R', "U'", "R'", "U'", 'R2']
const turnTop: ReadonlyArray<Sequence> = [['U'], ["U'"], ['U2']]
const sides: ReadonlyArray<Face> = ['F', 'R', 'B', 'L']
const around = (moves: Sequence) =>
  Arr.map(sides, (_, offset) =>
    Arr.map(moves, (move) => {
      const face = moveFace(move)
      const index = Arr.findFirstIndex(sides, (side) => side === face)
      if (Option.isNone(index)) {
        return move
      }
      const rotated = sides[(index.value + offset) % 4] ?? face
      const direction = moveDirection(move)
      if (direction === 'cw') {
        return rotated
      }
      return direction === 'double' ? (`${rotated}2` as const) : (`${rotated}'` as const)
    })
  )

// Lift a piece, turn the top, then restore the side. Only use sequences
// that return every previously placed piece to its slot.
const triggers = Arr.flatMap(turnTop, (turn) => [...around(['R', ...turn, "R'"]), ...around(["L'", ...turn, 'L'])])
const crossTurns: ReadonlyArray<Sequence> = [...around(['F']), ...around(["F'"]), ...around(['F2']), ...triggers]
const middleTurns = [...around(rightInsert), ...around(leftInsert)]
const stages = [
  {
    id: 'white-cross',
    label: 'White cross',
    pieces: bottomEdges,
    moves: ['F2'],
    name: 'Edge placement',
    goal: 'Build a white plus around the bottom center. Match each side sticker to its center.',
    rule: 'Line up the side color first. A half turn brings a white sticker from the top to the bottom.',
    protects: 'Placed cross edges',
    turns: crossTurns,
  },
  {
    id: 'white-corners',
    label: 'White corners',
    pieces: bottomCorners,
    moves: ['R', 'U', "R'"],
    name: 'Corner insert',
    goal: 'Find the corner with white and the two colors of the neighboring centers.',
    rule: 'Lift the slot, turn the top and close the slot. A trapped corner may need to come out first.',
    protects: 'White cross and placed corners',
    turns: triggers,
  },
  {
    id: 'middle-edges',
    label: 'Middle edges',
    pieces: middleEdges,
    moves: rightInsert,
    name: 'Middle insert',
    goal: 'Find an edge with no yellow or white. Its colors tell you which two centers it belongs between.',
    rule: 'Move the edge away from its slot, then restore the white corner with the edge beside it.',
    protects: 'First layer and placed edges',
    turns: middleTurns,
  },
  {
    id: 'yellow-cross',
    label: 'Yellow cross',
    pieces: topEdges,
    moves: yellowCross,
    name: 'Cross trigger',
    goal: 'Look at the four edges around the yellow center. Ignore the corners for now.',
    rule: 'Open a side, perform a trigger and close the side to flip top edges. Repeat for a dot or an L.',
    protects: 'First two layers',
    turns: around(yellowCross),
  },
  {
    id: 'yellow-top',
    label: 'Yellow face',
    pieces: topCorners,
    moves: SUNE_MOVES,
    name: 'Sune',
    goal: 'Turn the remaining yellow corner stickers upward.',
    rule: 'Sune twists three corners. Check the new pattern after each sequence.',
    protects: 'Yellow cross and first two layers',
    turns: around(SUNE_MOVES),
  },
  {
    id: 'position-corners',
    label: 'Position corners',
    pieces: topCorners,
    moves: T_PERM_MOVES,
    name: 'T-perm',
    goal: 'Match both side stickers of each yellow corner to their centers.',
    rule: 'Swap two adjacent corners and two edges. Leave the edges for the last step.',
    protects: 'Yellow face and first two layers',
    turns: around(T_PERM_MOVES),
  },
  {
    id: 'position-edges',
    label: 'Position edges',
    pieces: topEdges,
    moves: cycleEdges,
    name: 'Edge cycle',
    goal: 'Match the last side stickers to their centers.',
    rule: 'Cycle three edges while the fourth stays put. A second cycle may be needed.',
    protects: 'All corners and first two layers',
    turns: around(cycleEdges),
  },
] as const
type Stage = (typeof stages)[number]
export const stages3 = Arr.map(stages, (stage, i) => ({ id: stage.id, label: `${i + 1}. ${stage.label}` }))
export const lessons3 = Arr.map(stages, (stage, i) => ({
  id: stage.id,
  stepNumber: i + 1,
  title: stage.label,
  subtitle: stage.name,
  goal: stage.goal,
  keyRule: stage.rule,
  algorithmName: stage.name,
  moves: stage.moves,
  demoStart: applyMoves(solved3, invertMoves(stage.moves)),
}))
export const drills3 = [
  ...Arr.map(stages, (stage) => ({
    id: stage.id,
    name: stage.name,
    category: stage.label,
    description: stage.rule,
    moves: stage.moves,
    targetReps: 5,
  })),
  {
    id: 'left-middle',
    name: 'Left edge insert',
    category: 'Middle edges',
    description:
      'Find the edge above the front center. Its second color belongs on the left. Turn the top away from that slot, insert the edge and restore the white corner.',
    moves: leftInsert,
    targetReps: 5,
  },
  {
    id: 'reverse-cycle',
    name: 'Reverse edge cycle',
    category: 'Position edges',
    description:
      'Find the single matching edge. Compare the other three side colors with their destinations. This cycle travels in the opposite direction to the edge cycle lesson.',
    moves: invertMoves(cycleEdges),
    targetReps: 5,
  },
] as const

const placed = (state: CubeState, stage: Stage, piece: Piece) =>
  stage.id === 'yellow-cross' || stage.id === 'yellow-top' ? state[piece[0] ?? 0] === 'Y' : matches(state, piece)
const currentStage = (state: CubeState) =>
  Arr.findFirst(stages, (s) => !Arr.every(s.pieces, (p) => placed(state, s, p)))
export const detect3 = (state: CubeState) =>
  Option.match(currentStage(state), { onNone: () => 'solved', onSome: (s) => s.id })

const locate = (state: CubeState, target: Piece) => {
  const colors = pieceColors(solved3, target)
  return Option.getOrElse(
    Arr.findFirst(target.length === 2 ? edges : corners, (p) => {
      const key = pieceColors(state, p)
      return Str.includes(colors)(key + key)
    }),
    () => target
  )
}

// For an insertion only the target piece's position and orientation matter.
// For the last layer search whole beginner algorithms, one at a time.
const plan = (state: CubeState, stage: Stage, target: Piece, insert: boolean) => {
  const locked = Arr.filter(stage.pieces, (p) => matches(state, p))
  const actions: ReadonlyArray<Sequence> = [
    ...(stage.id === 'position-edges' ? [] : turnTop),
    ...Arr.filter<Sequence>((turn) => {
      if (!insert) {
        return true
      }
      const after = applyMoves(solved3, turn)
      return Arr.every(locked, (p) => matches(after, p))
    })(stage.turns),
  ]
  const queue: Array<{ cube: CubeState; path: Array<Sequence> }> = [{ cube: state, path: [] }]
  let seen = HashSet.empty<string>()
  for (const { cube, path } of queue) {
    const slot = insert ? locate(cube, target) : target
    const key = insert ? `${slot[0]}${pieceColors(cube, slot)}` : cubeKey(cube)
    if (HashSet.has(seen, key)) {
      continue
    }
    seen = HashSet.add(seen, key)
    for (const action of actions) {
      const next = applyMoves(cube, action)
      const nextPath = [...path, action]
      if (insert ? matches(next, target) : Arr.every(stage.pieces, (p) => placed(next, stage, p))) {
        if (insert) {
          return Arr.flatten(nextPath)
        }
        const first = nextPath[0] ?? []
        return Str.startsWith('U')(first[0] ?? '') ? [...first, ...(nextPath[1] ?? [])] : first
      }
      queue.push({ cube: next, path: nextPath })
    }
  }
  return []
}

const yellowShape = (state: CubeState, missing: number) => {
  if (missing === 4) {
    return 'Dot'
  }
  if ((state[1] === 'Y' && state[7] === 'Y') || (state[3] === 'Y' && state[5] === 'Y')) {
    return 'Line'
  }
  return 'L shape'
}

const explainPlacement = (stage: Stage, slot: Piece, moves: Sequence) => {
  if (stage.id === 'white-cross') {
    const finish = Arr.last(moves)
    if (Option.isSome(finish) && moveDirection(finish.value) === 'double') {
      return 'The last half turn drops white onto the bottom and lines up the other color with its center.'
    }
    return 'Bring the white sticker to the bottom from the side. Check that its other color matches the center.'
  }
  if (stage.id === 'middle-edges' && Arr.contains(middleEdges, slot)) {
    return 'This edge is trapped in the middle. The first insert lifts it out. The next puts it back in the right slot.'
  }
  if (stage.id === 'white-corners' && Arr.contains(bottomCorners, slot)) {
    return 'Lift this corner out of the bottom. Turn it into position above its two side colors, then insert it.'
  }
  return stage.rule
}

export const coach3 = (state: CubeState): CoachStep => {
  const current = currentStage(state)
  if (Option.isNone(current)) {
    return SOLVED_STEP
  }
  const stage = current.value
  const missing = Arr.filter(stage.pieces, (p) => !placed(state, stage, p))
  const target = missing[0] ?? []
  const insert = stage.id === 'white-cross' || stage.id === 'white-corners' || stage.id === 'middle-edges'
  const moves = plan(state, stage, target, insert)
  const slot = locate(state, target)
  const colors = Arr.join(
    Arr.map(target, (i) => COLOR_NAMES[solved3[i] ?? 'W']),
    ' · '
  )
  const pattern = stage.id === 'yellow-cross' ? yellowShape(state, missing.length) : `${missing.length} to go`
  const reason = insert ? explainPlacement(stage, slot, moves) : stage.rule
  const aim = Str.startsWith('U')(moves[0] ?? '') && stage.id !== 'middle-edges'
  const align = aim && moves.length === 1
  return {
    stage: stage.id,
    patternId: stage.id,
    title: stage.label,
    patternName: insert ? colors : pattern,
    whatISee: insert ? `Find the highlighted ${colors} piece. ${stage.goal}` : stage.goal,
    algorithmName: align ? 'Top alignment' : stage.name,
    whyThisWorks: align ? 'A top turn lines up the pieces with their centers.' : reason,
    protects: stage.protects,
    setupMoveCount: aim && !align ? 1 : 0,
    highlightIndices: insert ? slot : Arr.flatten(missing),
    explanation: stage.goal,
    tip: stage.rule,
    moves,
  }
}
