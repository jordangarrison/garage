import { assert, it } from '@effect/vitest'
import { applyMoves, solvedCube } from '@garage/cube'
import * as Arr from 'effect/Array'

import { assembleScan, faces, readFace } from '../src/scan.js'

const palette = {
  Y: [248, 211, 12],
  W: [211, 215, 209],
  R: [193, 26, 35],
  O: [235, 106, 24],
  B: [26, 73, 176],
  G: [18, 168, 77],
} as const

it.each([2, 3, 4, 5])('reads a scrambled %i×%i cube in camera order with glare and black seams', (size) => {
  const cube = applyMoves(solvedCube(size), ['U', 'R', 'F', 'D', 'B', 'L'])
  const cells = size * size
  const captures = Arr.map(faces, ({ index }) => {
    const data = new Uint8ClampedArray((size * 12) ** 2 * 4)
    for (let i = 0; i < cells; i++) {
      const rgb = palette[cube[index * cells + i] ?? 'W']
      for (let y = 1; y < 11; y++) {
        for (let x = 1; x < 11; x++) {
          const offset = ((Math.floor(i / size) * 12 + y) * size * 12 + (i % size) * 12 + x) * 4
          data.set(x === 6 && y === 6 ? [255, 255, 255] : rgb, offset)
        }
      }
    }
    const colors = readFace({ data, size })
    return Arr.filter(colors, (color) => color !== '_')
  })
  assert.deepEqual(assembleScan(captures), cube)
})

it('leaves dark or split samples unresolved', () => {
  const data = new Uint8ClampedArray(24 * 24 * 4)
  for (let i = 0; i < 24 * 6; i++) {
    data.set([180, 10, 10], 4 * i)
  }
  assert.deepEqual(readFace({ data, size: 2 }), ['_', '_', '_', '_'])
})
