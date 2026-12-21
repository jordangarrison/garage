import { expect, it } from 'vitest'

import { Thumbstick } from '../src/stick'

it('starts at the thumb and ignores small movements until a deliberate drag', () => {
  const stick = new Thumbstick(28, 630)
  stick.move(22, 635, 42)
  expect(stick.direction).toBe('')
  stick.move(12, 630, 42)
  expect(stick.direction).toBe('l')
  stick.move(26, 629, 42)
  expect(stick.direction).toBe('')
})
it('holds the current direction near a diagonal and turns on a clear change', () => {
  const stick = new Thumbstick(120, 200)
  stick.move(140, 200, 42)
  expect(stick.direction).toBe('r')
  stick.move(140, 178, 42)
  expect(stick.direction).toBe('r')
  stick.move(140, 170, 42)
  expect(stick.direction).toBe('u')
})
it('moves the base with a long swipe so reversing does not require returning to the start', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 100, 40)
  expect(stick.y).toBe(140)
  expect(stick.dy).toBe(-40)
  stick.move(100, 155, 40)
  expect(stick.direction).toBe('d')
})
