import * as Arr from 'effect/Array'
import * as Fn from 'effect/Function'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { solvedCube } from './cube.js'
import type { CubeState } from './cube.js'
import { ALL_COLORS, countColors } from './validate.js'
import type { CubeValidation } from './validate.js'

export const solved3 = solvedCube(3)
export type Piece = ReadonlyArray<number>

// Corner stickers wind clockwise. Edges start with U/D, or F/B in the middle.
export const topCorners = [
  [0, 36, 47],
  [2, 45, 11],
  [6, 18, 38],
  [8, 9, 20],
]
export const bottomCorners = [
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
]
export const topEdges = [
  [7, 19],
  [5, 10],
  [1, 46],
  [3, 37],
]
export const middleEdges = [
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14],
]
export const bottomEdges = [
  [28, 25],
  [32, 16],
  [34, 52],
  [30, 43],
]
export const corners = [...topCorners, ...bottomCorners]
export const edges = [...topEdges, ...middleEdges, ...bottomEdges]

export const pieceColors: { (piece: Piece): (state: CubeState) => string; (state: CubeState, piece: Piece): string } =
  Fn.dual(2, (state: CubeState, piece: Piece) =>
    Arr.join(
      Arr.map(piece, (i) => state[i] ?? ''),
      ''
    )
  )
export const matches: { (piece: Piece): (state: CubeState) => boolean; (state: CubeState, piece: Piece): boolean } =
  Fn.dual(2, (state: CubeState, piece: Piece) => Arr.every(piece, (i) => state[i] === solved3[i]))

const readPieces = (state: CubeState, slots: ReadonlyArray<Piece>, orientations: number) => {
  const homes = Arr.map(slots, (p) => pieceColors(solved3, p))
  const order: Array<number> = []
  let twist = 0
  let inversions = 0
  for (const slot of slots) {
    const colors = pieceColors(state, slot)
    const id = Arr.findFirstIndex(homes, (home) => Str.includes(home)(colors + colors))
    if (Option.isNone(id) || Arr.contains(order, id.value)) {
      return { error: 'Check for duplicate, missing or reversed pieces.' }
    }
    twist += Option.getOrElse(Str.indexOf(homes[id.value] ?? '')(colors + colors), () => 0)
    for (const prior of order) {
      if (prior > id.value) {
        inversions++
      }
    }
    order.push(id.value)
  }
  if (twist % orientations !== 0) {
    return {
      error:
        orientations === 2
          ? 'Check the edge colors. A single flipped edge is impossible.'
          : 'Check the corners. Their twists do not balance.',
    }
  }
  return { parity: inversions % 2 }
}

export const validate3 = (state: CubeState): CubeValidation => {
  if (state.length !== 54 || !Arr.every([4, 13, 22, 31, 40, 49], (i) => state[i] === solved3[i])) {
    return { valid: false, reason: 'Hold yellow up and green toward you. Check the six centers.' }
  }
  const counts = countColors(state)
  if (!Arr.every(ALL_COLORS, (color) => counts[color] === 9)) {
    return { valid: false, reason: 'Each color needs exactly nine stickers.' }
  }
  const corner = readPieces(state, corners, 3)
  const edge = readPieces(state, edges, 2)
  if (corner.error !== undefined) {
    return { valid: false, reason: corner.error }
  }
  if (edge.error !== undefined) {
    return { valid: false, reason: edge.error }
  }
  if (edge.parity !== corner.parity) {
    return { valid: false, reason: 'Two pieces appear swapped. Check the side colors against the centers.' }
  }
  return { valid: true }
}
