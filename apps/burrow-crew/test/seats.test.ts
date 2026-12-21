import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { phoneSeat } from '../src/seats'

it('reserves keyboard seats only in desktop mode', () => {
  expect(Option.getOrUndefined(phoneSeat({ tv: false, occupied: () => false }))).toBe(2)
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: () => false }))).toBe(0)
  expect(Option.getOrUndefined(phoneSeat({ tv: false, occupied: (id) => id >= 2 }))).toBeUndefined()
})
it('seats seven phones and reuses disconnected seats in TV mode', () => {
  for (let count = 0; count < 7; count++) {
    expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: (id) => id < count }))).toBe(count)
  }
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: () => true }))).toBeUndefined()
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: (id) => id !== 1 }))).toBe(1)
})
it('restores the previous phone number when free and respects keyboard seats', () => {
  expect(Option.getOrUndefined(phoneSeat({ tv: true, preferred: 4, occupied: () => false }))).toBe(4)
  expect(Option.getOrUndefined(phoneSeat({ tv: true, preferred: 4, occupied: (id) => id === 4 }))).toBe(0)
  expect(Option.getOrUndefined(phoneSeat({ tv: false, preferred: 0, occupied: () => false }))).toBe(2)
})
