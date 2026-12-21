import * as Arr from 'effect/Array'
import { expect, it } from 'vitest'

import { height, width } from '../src/game'
import { levels } from '../src/levels'

it('offers ten different mines with all five animals', () => {
  expect(levels).toHaveLength(10)
  expect(Arr.dedupe(Arr.map(levels, (level) => level.name))).toHaveLength(10)
  expect(Arr.dedupe(Arr.map(levels, (level) => level.animal))).toHaveLength(5)
})

for (const level of levels) {
  it(level.name + ' keeps every spawn safe and each patrol moving inside a tunnel', () => {
    const { tunnels, enemies, gems, powerAt, rescueAt } = level
    for (let x = 1; x < width - 1; x++) {
      expect(tunnels).toContain(width + x)
    }
    const cells = [...tunnels, ...gems, powerAt]
    expect(Arr.dedupe(cells)).toHaveLength(cells.length)
    for (const at of cells) {
      expect(at % width).toBeGreaterThan(0)
      expect(at % width).toBeLessThan(width - 1)
      expect(at).toBeLessThan(width * (height - 1))
      expect(at).toBeGreaterThan(width)
    }
    expect(tunnels).toContain(rescueAt)
    expect(rescueAt).toBeGreaterThan(width * 9)
    expect(gems.length).toBeGreaterThanOrEqual(6)
    expect(enemies.length).toBeGreaterThanOrEqual(5)
    for (const { at, delta } of enemies) {
      expect(at).toBeGreaterThanOrEqual(width * 3)
      expect(tunnels).toContain(at)
      expect(tunnels).toContain(at + delta)
    }
  })
}
