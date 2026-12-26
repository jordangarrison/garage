import * as Arr from 'effect/Array'

import type { CoachStage } from './coach.js'
import { applyMoves, cubeSize, invertMoves, solvedCube, stickerDestinations, moveFace } from './cube.js'
import type { CubeState, Move } from './cube.js'
import type { DrillId, LessonId } from './curriculum.js'
import { COLOR_NAMES } from './validate.js'

type Topic = CoachStage | LessonId | DrillId

export const practiceForLesson = (id: LessonId): DrillId => {
  switch (id) {
    case 'notation':
      return 'right-trigger'
    case 'white-layer':
      return 'white-corners'
    case 'yellow-face':
      return 'sune'
    case 'final-corners':
      return 't-perm'
    default:
      return id
  }
}

export const practiceCase = ({
  moves,
  variant,
  size,
}: {
  readonly moves: ReadonlyArray<Move>
  readonly variant: number
  readonly size: number
}) => {
  // Vary the approach to the same pattern. Avoid cancelling the first turn.
  const first = moves[0] ?? 'R'
  const setups: ReadonlyArray<Move> = moveFace(first) === 'U' ? ['F', "F'", 'F2'] : ['U', "U'", 'U2']
  const setup = setups[variant - 1]
  const sequence = setup === undefined ? moves : [setup, ...moves]
  return { moves: sequence, start: applyMoves(solvedCube(size), invertMoves(sequence)) }
}

const focus = (topic: Topic, size: number, target: number) => {
  const row = Math.floor(target / size) % size
  const col = target % size
  const borders = Number(row === 0 || row === size - 1) + Number(col === 0 || col === size - 1)
  const face = Math.floor(target / (size * size))
  switch (topic) {
    case 'bars':
    case 'centers':
      return borders === 0
    case 'wings':
    case 'parity':
    case 'left-middle':
    case 'reverse-cycle':
    case 'middle-edges':
    case 'position-edges':
      return borders === 1
    case 'white-cross':
      return face === 3 && borders === 1
    case 'white-layer':
    case 'white-corners':
    case 'right-trigger':
    case 'left-trigger':
      return face === 3 && borders === 2
    case 'yellow-cross':
      return face === 0 && borders === 1
    case 'yellow-top':
    case 'yellow-face':
    case 'sune':
      return face === 0 && borders === 2
    default:
      return borders === 2
  }
}

const checkpointFor = (topic: Topic) => {
  switch (topic) {
    case 'parity':
      return 'Check the corners. Only the inner slice should have turned.'
    case 'bars':
      return 'Find the fixed center again. Check the four stickers directly beside it.'
    case 'centers':
      return 'Look inside the border of each face. Count how many center stickers now match the face color.'
    case 'wings':
      return 'Check both sides of the edge strip. Matching just one side can hide a reversed wing.'
    case 'white-cross':
      return 'Check the white edge from below, then match its side color to the center.'
    case 'white-layer':
    case 'white-corners':
    case 'right-trigger':
    case 'left-trigger':
      return 'Check the corner from three sides. White goes underneath and the two side colors must fit their rows.'
    case 'middle-edges':
    case 'left-middle':
      return 'Look for a matching pair of side colors and check the white corner under the edge.'
    case 'yellow-cross':
      return 'Count yellow edges facing up. Ignore the corners when checking the cross.'
    case 'sune':
    case 'yellow-face':
    case 'yellow-top':
      return 'Count yellow corners facing up. Recheck the pattern before repeating.'
    case 'position-corners':
    case 'final-corners':
    case 't-perm':
      return 'Look along the top row of every side. Check whether each pair of corner stickers matches.'
    case 'position-edges':
    case 'reverse-cycle':
      return 'Check the top edge against the two corners beside it on each side.'
    default:
      return 'Compare your cube with the finish diagram.'
  }
}

// Rewind the active sequence so stepping, undo and resumed solves track one physical sticker.
export const traceSequence = ({
  cube,
  moves,
  cursor,
  topic,
  highlights = [],
}: {
  readonly cube: CubeState
  readonly moves: ReadonlyArray<Move>
  readonly cursor: number
  readonly topic: Topic
  readonly highlights?: ReadonlyArray<number>
}) => {
  const size = cubeSize(cube)
  const done = Arr.take(moves, cursor)
  const before = applyMoves(cube, invertMoves(done))
  const after = applyMoves(cube, Arr.drop(moves, cursor))
  const solved = solvedCube(size)
  const targets = stickerDestinations({ size, moves })
  let source = 0
  let best = -1
  for (const [i, to] of targets.entries()) {
    if (i === to) {
      continue
    }
    const score =
      Number(before[to] !== after[to]) * 16 +
      Number(Arr.contains(highlights, i)) * 8 +
      Number(focus(topic, size, to)) * 4 +
      Number(solved[to] === after[to]) * 2 +
      Number(Math.floor(i / (size * size)) !== Math.floor(to / (size * size)))
    if (score > best) {
      source = i
      best = score
    }
  }
  const at = (prefix: ReadonlyArray<Move>) => stickerDestinations({ size, moves: prefix })[source] ?? source
  const current = at(done)
  const next = at(Arr.take(moves, cursor + 1))
  const destination = targets[source] ?? source
  return {
    checkpoint: checkpointFor(topic),
    before,
    after,
    source,
    current,
    next,
    destination,
    color: before[source] ?? 'W',
  }
}

export const stickerLocation = ({ index, size }: { readonly index: number; readonly size: number }) => {
  const face = Math.floor(index / (size * size))
  const name = ['Top', 'Right', 'Front', 'Bottom', 'Left', 'Back'][face] ?? 'Top'
  const row = (Math.floor(index / size) % size) + 1
  const column = (index % size) + 1
  return { face, name, row, column, label: `${name} · row ${row}, column ${column}` }
}

export const movePurpose = ({
  cube,
  remaining,
  setup,
}: {
  readonly cube: CubeState
  readonly remaining: ReadonlyArray<Move>
  readonly setup: boolean
}) => {
  const move = remaining[0]
  if (move === undefined) {
    return 'Compare the marked sticker with the finish diagram.'
  }
  if (setup) {
    return 'Set up the pattern. This turn puts pieces in reach of the main sequence.'
  }
  if (remaining.length === 1) {
    return 'Finish the sequence. Check the marked destination before moving on.'
  }
  const size = cubeSize(cube)
  const end = applyMoves(cube, remaining)
  const step = stickerDestinations({ size, moves: [move] })
  const finish = stickerDestinations({ size, moves: remaining })
  const placed = Arr.filter(step, (to, i) => to !== i && to === finish[i] && cube[to] !== end[to])
  const restored = Arr.filter(
    Arr.range(0, cube.length - 1),
    (i) => step[i] !== i && i === finish[i] && cube[i] !== cube[step[i] ?? i]
  )
  if (placed.length > 0) {
    const index = placed[0] ?? 0
    return `This places ${COLOR_NAMES[end[index] ?? 'W']} on ${stickerLocation({ index, size }).label}. Check it again when the sequence ends.`
  }
  if (restored.length > 0) {
    const index = restored[0] ?? 0
    return `Make room. The ${COLOR_NAMES[cube[index] ?? 'W']} sticker on ${stickerLocation({ index, size }).label} moves away temporarily. It will come back by the end.`
  }
  return 'Carry the pieces into position for the next turn. Check the result after the whole sequence.'
}
