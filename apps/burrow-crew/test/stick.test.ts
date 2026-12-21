import { expect, it } from 'vitest'

import { Thumbstick } from '../src/stick'

it('starts at the thumb and ignores small movements until a deliberate drag', () => {
  const stick = new Thumbstick(28, 630)
  stick.move(22, 635)
  expect(stick.direction).toBe('')
  stick.move(12, 630)
  expect(stick.direction).toBe('l')
  stick.move(stick.x, stick.y + 1)
  expect(stick.direction).toBe('')
})
it('holds the current direction near a diagonal and turns on a clear change', () => {
  const stick = new Thumbstick(120, 200)
  stick.move(140, 200)
  expect(stick.direction).toBe('r')
  stick.move(140, 192)
  expect(stick.direction).toBe('r')
  stick.move(140, 186)
  expect(stick.direction).toBe('u')
})
it('moves the base with a long swipe so reversing does not require returning to the start', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 100)
  expect(stick.y).toBe(108)
  expect(stick.dy).toBe(-8)
  stick.move(100, 118)
  expect(stick.direction).toBe('d')
})

it('makes short consecutive right-angle turns after long swipes', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 200)
  expect(stick.direction).toBe('u')
  stick.move(111, 200)
  expect(stick.direction).toBe('r')
  stick.move(137, 200)
  stick.move(137, 211)
  expect(stick.direction).toBe('d')
  stick.move(137, 237)
  stick.move(126, 237)
  expect(stick.direction).toBe('l')
  stick.move(100, 237)
  stick.move(100, 226)
  expect(stick.direction).toBe('u')
})

it('stays engaged through a curved turn without sending a stop', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 200)
  for (let i = 1; i <= 10; i++) {
    stick.move(100 + i, 200 + i)
    expect(stick.direction).not.toBe('')
  }
  expect(stick.direction).toBe('r')
})
