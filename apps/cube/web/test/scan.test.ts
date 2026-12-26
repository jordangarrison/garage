import { assert, it } from '@effect/vitest'
import { applyMoves, solvedCube } from '@garage/cube'
import * as Arr from 'effect/Array'

import { assembleScan, faces, sampleFace, consensus, calibratedColor } from '../src/scan.js'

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
    const colors = Arr.map(sampleFace({ data, size }), (item) => item.color)
    return Arr.filter(colors, (color) => color !== '_')
  })
  assert.deepEqual(assembleScan(captures), cube)
})

it('leaves dark or split samples unresolved', () => {
  const data = new Uint8ClampedArray(24 * 24 * 4)
  for (let i = 0; i < 24 * 6; i++) {
    data.set([180, 10, 10], 4 * i)
  }
  assert.deepEqual(
    Arr.map(sampleFace({ data, size: 2 }), (item) => item.color),
    ['_', '_', '_', '_']
  )
})

it('uses confirmed washed-out blue as a reference without changing bright white or stronger blue', () => {
  const refs = [{ color: 'B', rgb: [114, 121, 121] }] as const
  const reading = { color: '_', rgb: [110, 117, 117] } as const
  assert.equal(calibratedColor({ reading, refs }), 'B')
  assert.equal(calibratedColor({ reading: { ...reading, rgb: [226, 235, 236] }, refs }), 'W')
  assert.equal(calibratedColor({ reading: { ...reading, rgb: [93, 118, 124] }, refs }), 'B')
  assert.equal(calibratedColor({ reading: { ...reading, rgb: [125, 119, 113] }, refs }), '_')
  assert.equal(calibratedColor({ reading, refs: [...refs, { color: 'W', rgb: [114, 121, 121] }] }), '_')
})

it('keeps each stable sticker when another flickers during capture', () => {
  const blue = { color: 'B', rgb: [30, 50, 180] } as const
  const red = { color: 'R', rgb: [190, 20, 10] } as const
  const white = { color: 'W', rgb: [220, 220, 220] } as const
  const held = consensus([
    [red, blue],
    [blue, red],
    [blue, red],
    [white, blue],
    [blue, white],
  ])
  assert.deepEqual(
    Arr.map(held, (item) => item.color),
    ['B', '_']
  )
})

it('applies a color correction across exposures on later faces', () => {
  const data = new Uint8ClampedArray(24 * 24 * 4)
  for (let i = 0; i < 24 * 24; i++) {
    data.set([165, 35, 7], i * 4)
  }
  const input = { data, size: 2 }
  assert.equal(sampleFace(input)[0]?.color, 'R')
  assert.equal(sampleFace({ ...input, refs: [{ color: 'O', rgb: [222, 49, 10] }] })[0]?.color, 'O')
})
