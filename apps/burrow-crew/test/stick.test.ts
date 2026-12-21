import { expect, it } from 'vitest'

import { Thumbstick, toPadPoint } from '../src/stick'

it('starts at the thumb and ignores small movements until a deliberate drag', () => {
  const stick = new Thumbstick(28, 630)
  stick.move(22, 635)
  expect(stick.direction).toBe('')
  stick.move(14, 630)
  expect(stick.direction).toBe('l')
  stick.move(stick.x, stick.y + 1)
  expect(stick.direction).toBe('')
})

it('holds the current direction near a diagonal and turns on a clear change', () => {
  const stick = new Thumbstick(120, 200)
  stick.move(140, 200)
  expect(stick.direction).toBe('r')
  stick.move(140, 182)
  expect(stick.direction).toBe('r')
  stick.move(140, 178)
  expect(stick.direction).toBe('u')
})

it('moves the base with a long swipe so reversing does not require returning to the start', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 100)
  expect(stick.y).toBe(118)
  expect(stick.dy).toBe(-18)
  stick.move(100, 124)
  expect(stick.direction).toBe('d')
})

it('stays engaged through small inward thumb wobble while holding a direction', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 260)
  expect(stick.direction).toBe('u')
  stick.move(100, 270)
  expect(stick.direction).toBe('u')
})

it('rolls smoothly through all four directions without lifting or sending a stop', () => {
  const stick = new Thumbstick(100, 200)
  const seen: Array<string> = []
  const steps = 36
  for (let i = 0; i <= steps; i++) {
    const angle = -Math.PI / 2 + (i / steps) * Math.PI * 2
    stick.move(100 + Math.cos(angle) * 26, 200 + Math.sin(angle) * 26)
    expect(stick.direction).not.toBe('')
    if (seen.at(-1) !== stick.direction) {
      seen.push(stick.direction)
    }
  }
  expect(seen).toEqual(['u', 'r', 'd', 'l', 'u'])
})

it('makes consecutive right-angle turns after long swipes', () => {
  const stick = new Thumbstick(100, 300)
  stick.move(100, 200)
  expect(stick.direction).toBe('u')
  stick.move(126, 200)
  expect(stick.direction).toBe('r')
  stick.move(160, 200)
  stick.move(160, 226)
  expect(stick.direction).toBe('d')
  stick.move(160, 260)
  stick.move(134, 260)
  expect(stick.direction).toBe('l')
  stick.move(100, 260)
  stick.move(100, 234)
  expect(stick.direction).toBe('u')
})

it('maps viewport coordinates into rotated horizontal controller space in portrait mode', () => {
  const bounds = { left: 0, top: 0, right: 330, bottom: 422 }
  const start = toPadPoint({ clientX: 165, clientY: 200, bounds, rotated: true })
  const stick = new Thumbstick(start.x, start.y)
  // Moving toward the phone's right edge (clientX increases) steers UP on the rotated pad.
  const up = toPadPoint({ clientX: 200, clientY: 200, bounds, rotated: true })
  stick.move(up.x, up.y)
  expect(stick.direction).toBe('u')
  // Moving toward the phone's bottom (clientY increases) steers RIGHT on the rotated pad.
  const right = toPadPoint({ clientX: 165, clientY: 240, bounds, rotated: true })
  stick.move(right.x, right.y)
  expect(stick.direction).toBe('r')
})
