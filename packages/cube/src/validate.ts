import * as Arr from 'effect/Array'
import * as HashSet from 'effect/HashSet'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { SOLVED_CUBE, stickerAt } from './cube.js'
import type { CubeState, StickerColor } from './cube.js'

export const PaintColor = Schema.Literals(['W', 'Y', 'G', 'O', 'B', 'R', '_'])
export type PaintColor = typeof PaintColor.Type

export const BLANK_PAINT_CUBE: ReadonlyArray<PaintColor> = Arr.makeBy(24, () => '_')

export const ALL_COLORS: ReadonlyArray<StickerColor> = ['W', 'Y', 'G', 'O', 'B', 'R']

export const COLOR_NAMES: Readonly<Record<StickerColor, string>> = {
  W: 'White',
  Y: 'Yellow',
  G: 'Green',
  O: 'Orange',
  B: 'Blue',
  R: 'Red',
}

interface CornerSpec {
  readonly name: string
  /** Indices in clockwise order looking at the corner, starting with the U/D sticker. */
  readonly indices: readonly [number, number, number]
}

export const CORNER_SPECS: ReadonlyArray<CornerSpec> = [
  { name: 'UBL', indices: [0, 16, 21] },
  { name: 'UBR', indices: [1, 20, 5] },
  { name: 'UFL', indices: [2, 8, 17] },
  { name: 'UFR', indices: [3, 4, 9] },
  { name: 'DFL', indices: [12, 19, 10] },
  { name: 'DFR', indices: [13, 11, 6] },
  { name: 'DBL', indices: [14, 23, 18] },
  { name: 'DBR', indices: [15, 7, 22] },
]

const cornerTripleKey = (a: StickerColor, b: StickerColor, c: StickerColor): string => `${a}${b}${c}`

const SOLVED_CORNER_SIGNATURES: ReadonlyArray<{
  readonly id: number
  readonly rotations: readonly [string, string, string]
}> = Arr.map(CORNER_SPECS, (spec, id) => {
  const [i0, i1, i2] = spec.indices
  const c0 = stickerAt(SOLVED_CUBE, i0)
  const c1 = stickerAt(SOLVED_CUBE, i1)
  const c2 = stickerAt(SOLVED_CUBE, i2)
  return {
    id,
    rotations: [cornerTripleKey(c0, c1, c2), cornerTripleKey(c1, c2, c0), cornerTripleKey(c2, c0, c1)] as const,
  }
})

export type CubeValidation = { readonly valid: true } | { readonly valid: false; readonly reason: string }

export const countColors = (stickers: ReadonlyArray<PaintColor>): Record<StickerColor, number> => {
  const counts: Record<StickerColor, number> = { W: 0, Y: 0, G: 0, O: 0, B: 0, R: 0 }
  for (const color of stickers) {
    if (color !== '_') {
      counts[color] += 1
    }
  }
  return counts
}

export const toCubeState = (stickers: ReadonlyArray<PaintColor>): Option.Option<CubeState> => {
  if (!Arr.contains([24, 54, 96, 150], stickers.length)) {
    return Option.none()
  }
  const out: Array<StickerColor> = []
  for (const color of stickers) {
    if (color === '_') {
      return Option.none()
    }
    out.push(color)
  }
  return Option.some(out)
}

export const validateCubeState = (state: CubeState): CubeValidation => {
  if (state.length !== 24) {
    return { valid: false, reason: 'Cube must have all 24 stickers.' }
  }

  const counts = countColors(state)
  for (const color of ALL_COLORS) {
    if (counts[color] !== 4) {
      return {
        valid: false,
        reason: `${COLOR_NAMES[color]} has ${counts[color]}/4 stickers (needs exactly 4).`,
      }
    }
  }

  let seenPieces = HashSet.empty<number>()
  let twistSum = 0

  for (const corner of CORNER_SPECS) {
    const [i0, i1, i2] = corner.indices
    const key = cornerTripleKey(stickerAt(state, i0), stickerAt(state, i1), stickerAt(state, i2))
    const match = Arr.findFirst(
      SOLVED_CORNER_SIGNATURES,
      (sig) => sig.rotations[0] === key || sig.rotations[1] === key || sig.rotations[2] === key
    )
    if (Option.isNone(match)) {
      return {
        valid: false,
        reason: `Corner ${corner.name} has an impossible color combination. Double-check its 3 stickers.`,
      }
    }
    if (HashSet.has(seenPieces, match.value.id)) {
      return {
        valid: false,
        reason: `Duplicate corner detected at ${corner.name}. Two corners have the same 3 colors.`,
      }
    }
    seenPieces = HashSet.add(seenPieces, match.value.id)
    const twist = match.value.rotations[0] === key ? 0 : match.value.rotations[1] === key ? 1 : 2
    twistSum += twist
  }

  if (twistSum % 3 !== 0) {
    return {
      valid: false,
      reason:
        'Corner twist parity is invalid — double-check the stickers on one corner (or check if a corner was physically twisted).',
    }
  }

  return { valid: true }
}

/**
 * If only one color has fewer than a full face of stickers,
 * fills all remaining blank ('_') slots with that last color.
 */
export const autoFillRemainingColor = (
  stickers: ReadonlyArray<PaintColor>
): Option.Option<ReadonlyArray<PaintColor>> => {
  const counts = countColors(stickers)
  const capacity = stickers.length / 6
  const incomplete = Arr.filter(ALL_COLORS, (color) => counts[color] < capacity)
  if (incomplete.length !== 1) {
    return Option.none()
  }
  const lastColor = incomplete[0]
  if (lastColor === undefined) {
    return Option.none()
  }
  const blanks = Arr.filter(stickers, (s) => s === '_').length
  if (blanks === 0 || blanks !== capacity - counts[lastColor]) {
    return Option.none()
  }
  return Option.some(Arr.map(stickers, (s) => (s === '_' ? lastColor : s)))
}
