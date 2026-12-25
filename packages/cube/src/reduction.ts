import * as Arr from 'effect/Array'
import * as HashSet from 'effect/HashSet'
import * as Option from 'effect/Option'

import type { CoachStep } from './coach.js'
import { coach3, lessons3, drills3 } from './coach3.js'
import { ALL_MOVES, INNER_MOVES, applyMoves, invertMoves, solvedCube, stickerDestinations } from './cube.js'
import type { Move, CubeState } from './cube.js'
import { validate3, solved3, pieceColors } from './pieces3.js'
import type { PuzzleSpec } from './puzzle.js'
import { autoFillRemainingColor } from './validate.js'
import type { CubeValidation } from './validate.js'

type Sequence = ReadonlyArray<Move>
const centerCycle: Sequence = ['R', '2U', "R'", '2B', 'R', "2U'", "R'", "2B'"]
const barCycle: Sequence = ['U', '3L2', "U'", '2R', 'U', '3L2', "U'", "2R'"]
const wingCycle: Sequence = ['R', 'U', "R'", '2U', 'R', "U'", "R'", "2U'"]
const moves = [...ALL_MOVES, ...INNER_MOVES]
const at = (indices: ReadonlyArray<number>, i: number) => indices[i] ?? i
type Turn = { move: Move; dest: ReadonlyArray<number> }
type Cycle = { a: number; b: number; c: number; setup: Sequence }

// Follow both stickers of one wing together. The first sticker visits exactly
// one side of each of the 24 slots, giving every wing a unique ordered color pair.
const wingSlots = (n: number, turns: ReadonlyArray<Turn>) => {
  const slots = [[1, 5 * n * n + n - 2]]
  for (const slot of slots) {
    for (const { dest } of turns) {
      const next = Arr.map(slot, (i) => at(dest, i))
      if (!Arr.some(slots, (p) => p[0] === next[0])) {
        slots.push(next)
      }
    }
  }
  return slots
}

// Conjugate one isolated three-cycle by short setup turns. Breadth-first
// traversal visits at most 24 × 23 × 22 ordered triples for each piece type.
const cycleTable = (n: number, turns: ReadonlyArray<Turn>, algorithm: Sequence, start: number) => {
  const dest = stickerDestinations({ size: n, moves: algorithm })
  const second = at(dest, start)
  const queue: Array<Cycle> = []
  const visited = new Uint8Array((6 * n * n) ** 3)
  const add = (a: number, b: number, c: number, setup: Sequence, move?: Move) => {
    const key = (a * 6 * n * n + b) * 6 * n * n + c
    if (visited[key] === 1) {
      return
    }
    visited[key] = 1
    queue.push({ a, b, c, setup: move === undefined ? setup : [...setup, move] })
  }
  add(start, second, at(dest, second), [])
  for (const { a, b, c, setup } of queue) {
    for (const { move, dest: turn } of turns) {
      add(at(turn, a), at(turn, b), at(turn, c), setup, move)
    }
  }
  return queue
}

const makeGroup = (n: number, turns: ReadonlyArray<Turn>, algorithm: Sequence, start: number) => {
  let table: ReadonlyArray<Cycle> = []
  const indices = [start]
  for (const index of indices) {
    for (const { dest } of turns) {
      const next = at(dest, index)
      if (!Arr.contains(indices, next)) {
        indices.push(next)
      }
    }
  }
  const nextCycle = (current: ReadonlyArray<string>, goal: ReadonlyArray<string>) => {
    if (table.length === 0) {
      table = cycleTable(n, turns, algorithm, start)
    }
    let best = Option.none<Cycle>()
    let gain = 0
    for (const candidate of table) {
      const { a, b, c } = candidate
      const score =
        Number(current[a] === goal[b]) +
        Number(current[b] === goal[c]) +
        Number(current[c] === goal[a]) -
        Number(current[a] === goal[a]) -
        Number(current[b] === goal[b]) -
        Number(current[c] === goal[c])
      if (score > gain) {
        gain = score
        best = Option.some(candidate)
        if (gain === 3) {
          break
        }
      }
    }
    if (Option.isNone(best)) {
      return undefined
    }
    const { a, b, c, setup } = best.value
    return {
      moves: [...invertMoves(setup), ...algorithm, ...setup],
      setupMoveCount: setup.length,
      highlightIndices: [a, b, c],
    }
  }
  return { indices, nextCycle }
}

const lessons = [
  {
    id: 'parity',
    title: 'Wing parity',
    moves: ['2R'],
    goal: 'A wing is the two-color piece beside a corner. These wings need an odd number of swaps.',
    keyRule: 'Turn just the second layer from the right. This cycles four wings and changes their parity.',
  },
  {
    id: 'centers',
    title: 'Center blocks',
    moves: centerCycle,
    goal: 'Build each solid center. Keep yellow up and green in front as your reference.',
    keyRule: 'A three-piece cycle trades center stickers. Reverse the setup turns to restore everything else.',
  },
  {
    id: 'bars',
    title: 'Center bars',
    moves: barCycle,
    goal: 'Fill the gaps around each fixed center to complete the 3×3 block.',
    keyRule: '3L2 turns just the middle vertical slice halfway. The second half turn restores the fixed centers.',
  },
  {
    id: 'wings',
    title: 'Pair edges',
    moves: wingCycle,
    goal: 'Group the two-color pieces between corners. Both colors must agree along each edge.',
    keyRule:
      'Cycle three wings to build matching edge strips. Once paired, turn only outer faces and solve like a 3×3.',
  },
] as const

const lessonStep = (
  lesson: (typeof lessons)[number],
  moves: Sequence,
  highlightIndices: ReadonlyArray<number>,
  setupMoveCount = 0
): CoachStep => ({
  stage: lesson.id,
  patternId: lesson.id,
  patternName: lesson.title,
  algorithmName: lesson.title,
  title: lesson.title,
  whatISee: lesson.goal,
  whyThisWorks: lesson.keyRule,
  protects: lesson.id === 'parity' ? 'Corners' : 'Pieces outside this cycle',
  setupMoveCount,
  highlightIndices,
  explanation: lesson.goal,
  tip: lesson.keyRule,
  moves,
})

export const reductionPuzzle = (n: 4 | 5): PuzzleSpec => {
  const solved = solvedCube(n)
  const turns = Arr.map(moves, (move) => ({ move, dest: stickerDestinations({ size: n, moves: [move] }) }))
  const slots = wingSlots(n, turns)
  const groups = [makeGroup(n, turns, centerCycle, 2 * n - 2), ...(n === 5 ? [makeGroup(n, turns, barCycle, 13)] : [])]
  const wings = makeGroup(n, turns, wingCycle, 1)
  const coreCoord = (x: number) => Number(x > 0) + Number(x === n - 1)
  const coreIndex = (i: number) => 9 * Math.floor(i / (n * n)) + 3 * coreCoord(Math.floor(i / n) % n) + coreCoord(i % n)
  const sample = Arr.map(
    solved3,
    (_, i) =>
      Math.floor(i / 9) * n * n +
      Math.floor(((Math.floor(i / 3) % 3) * (n - 1)) / 2) * n +
      Math.floor(((i % 3) * (n - 1)) / 2)
  )
  const project = (state: CubeState) => Arr.map(sample, (i) => state[i] ?? 'W')
  // Even cubes have no fixed edge middles. Pick a legal target arrangement
  // with the same permutation parity as the corners.
  const coreTarget = (state: CubeState) => {
    const core = project(state)
    if (n === 5) {
      return core
    }
    const target = Arr.map(solved3, (color, i) =>
      i % 3 !== 1 && Math.floor(i / 3) % 3 !== 1 ? (core[i] ?? color) : color
    )
    if (validate3(target).valid) {
      return target
    }
    return Arr.map(target, (color, i) => {
      if (i === 10) {
        return 'G'
      }
      return i === 19 ? 'O' : color
    })
  }
  const wingKeys = (state: CubeState) => {
    const keys: Array<string> = []
    for (const slot of slots) {
      keys[slot[0] ?? 0] = pieceColors(state, slot)
    }
    return keys
  }
  const validate = (state: CubeState): CubeValidation => {
    if (state.length !== solved.length) {
      return { valid: false, reason: 'Enter every sticker.' }
    }
    const core = validate3(coreTarget(state))
    if (!core.valid) {
      return core
    }
    for (const { indices } of groups) {
      for (const color of ['Y', 'O', 'G', 'W', 'R', 'B']) {
        if (Arr.filter(indices, (i) => state[i] === color).length !== 4) {
          return {
            valid: false,
            reason: 'Check the center blocks. Each color needs four matching center pieces of each type.',
          }
        }
      }
    }
    const keys = Arr.map(slots, (slot) => pieceColors(state, slot))
    if (
      HashSet.size(HashSet.fromIterable(keys)) !== 24 ||
      !Arr.every(slots, (slot) => Arr.contains(keys, pieceColors(solved, slot)))
    ) {
      return { valid: false, reason: 'Check the edge strips. A wing is missing, reversed or duplicated.' }
    }
    return { valid: true }
  }
  const getStep = (state: CubeState): CoachStep => {
    const core = project(state)
    if (n === 5 && core[4] !== 'Y') {
      return lessonStep(lessons[2], ['3L2'], [12, 62, 87, 137])
    }
    const current = wingKeys(state)
    const paired = Arr.every(slots, (slot) => pieceColors(state, slot) === pieceColors(core, Arr.map(slot, coreIndex)))
    const reduced = paired && validate3(core).valid
    const target = reduced ? core : coreTarget(state)
    const goal = wingKeys(Arr.map(solved, (_, i) => target[coreIndex(i)] ?? 'W'))
    const order = Arr.map(wings.indices, (i) =>
      Option.getOrElse(
        Arr.findFirstIndex(wings.indices, (j) => goal[j] === current[i]),
        () => -1
      )
    )
    let inversions = 0
    for (const [i, x] of order.entries()) {
      for (let j = 0; j < i; j++) {
        if ((order[j] ?? 0) > x) {
          inversions++
        }
      }
    }
    if (inversions % 2 === 1) {
      return lessonStep(
        lessons[0],
        ['2R'],
        Arr.filter(Arr.range(0, solved.length - 1), (i) => i % n === n - 2 && i < n * n)
      )
    }
    for (const [index, group] of groups.entries()) {
      if (Arr.every(group.indices, (i) => state[i] === solved[i])) {
        continue
      }
      const next = group.nextCycle(state, solved)
      if (next !== undefined) {
        return lessonStep(index === 0 ? lessons[1] : lessons[2], next.moves, next.highlightIndices, next.setupMoveCount)
      }
    }
    if (!reduced) {
      const next = wings.nextCycle(current, goal)
      if (next !== undefined) {
        return lessonStep(
          lessons[3],
          next.moves,
          Arr.flatten(Arr.filter(slots, (slot) => Arr.contains(next.highlightIndices, slot[0] ?? 0))),
          next.setupMoveCount
        )
      }
    }
    const step = coach3(core)
    return {
      ...step,
      highlightIndices: Arr.filter(Arr.range(0, solved.length - 1), (i) =>
        Arr.contains(step.highlightIndices, coreIndex(i))
      ),
    }
  }
  const intro = Arr.filter(lessons, (l) => n === 5 || l.id !== 'bars')
  const curriculum = Arr.map(intro, (l) => ({ ...l, subtitle: l.title, algorithmName: l.title }))
  const all = [...curriculum, ...lessons3]
  return {
    id: n === 4 ? '4x4' : '5x5',
    label: `${n}×${n} Cube`,
    size: n,
    scrambleLength: n === 4 ? 40 : 60,
    scrambleMoves: moves,
    allowedMoves: n === 4 ? moves : [...moves, '3L2'],
    validator: { validate, autoFill: autoFillRemainingColor },
    coach: {
      getStep,
      detectStage: (state) => getStep(state).stage,
      stages: Arr.map(all, (l, i) => ({ id: l.id, label: `${i + 1}. ${l.title}` })),
    },
    curriculum: {
      lessons: Arr.map(all, (l, i) => ({
        ...l,
        stepNumber: i + 1,
        demoStart: applyMoves(solved, invertMoves(l.moves)),
      })),
      drills: [
        ...Arr.map(intro, (l) => ({
          id: l.id,
          name: l.title,
          category: 'Reduction',
          description: l.keyRule,
          moves: l.moves,
          targetReps: 3,
        })),
        ...drills3,
      ],
    },
  }
}
