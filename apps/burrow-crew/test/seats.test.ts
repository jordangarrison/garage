import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { maxPlayers, phoneSeat, ReservedSeats } from '../src/seats'

it('reserves keyboard seats only in desktop mode', () => {
  expect(Option.getOrUndefined(phoneSeat({ tv: false, occupied: () => false }))).toBe(2)
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: () => false }))).toBe(0)
  expect(Option.getOrUndefined(phoneSeat({ tv: false, occupied: (id) => id >= 2 }))).toBeUndefined()
})
it('seats twelve phones and rejects a thirteenth in TV mode', () => {
  expect(maxPlayers).toBe(12)
  for (let count = 0; count < maxPlayers; count++) {
    expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: (id) => id < count }))).toBe(count)
  }
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: (id) => id < maxPlayers }))).toBeUndefined()
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: () => true }))).toBeUndefined()
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: (id) => id !== 1 }))).toBe(1)
  expect(Option.getOrUndefined(phoneSeat({ tv: true, occupied: (id) => id !== 11 }))).toBe(11)
})
it('seats ten phones in desktop mode alongside two keyboard seats', () => {
  for (let id = 2; id < maxPlayers; id++) {
    expect(Option.getOrUndefined(phoneSeat({ tv: false, occupied: (seat) => seat < id }))).toBe(id)
  }
  expect(Option.getOrUndefined(phoneSeat({ tv: false, occupied: (id) => id >= 2 && id < maxPlayers }))).toBeUndefined()
})
it('restores the previous phone number when free and respects keyboard seats', () => {
  expect(Option.getOrUndefined(phoneSeat({ tv: true, preferred: 4, occupied: () => false }))).toBe(4)
  expect(Option.getOrUndefined(phoneSeat({ tv: true, preferred: 11, occupied: () => false }))).toBe(11)
  expect(Option.getOrUndefined(phoneSeat({ tv: true, preferred: 4, occupied: (id) => id === 4 }))).toBe(0)
  expect(Option.getOrUndefined(phoneSeat({ tv: false, preferred: 0, occupied: () => false }))).toBe(2)
})

it('keeps a disconnected number for its owner even when a newcomer asks for it', () => {
  const seats = new ReservedSeats()
  const request = { tv: true, preferred: 0, occupied: (id: number) => id === 1 }
  seats.hold(0, 'first')
  expect(Option.getOrUndefined(seats.available({ ...request, controller: 'new' }))).toBe(2)
  expect(Option.getOrUndefined(seats.available({ ...request, controller: 'first', preferred: 5 }))).toBe(0)
  seats.release(0)
  expect(Option.getOrUndefined(seats.available({ ...request, controller: 'new' }))).toBe(0)
})

it('keeps a full room reserved and restores only the returning owner', () => {
  const seats = new ReservedSeats()
  const request = { tv: false, preferred: -1, occupied: (id: number) => id !== 4 }
  seats.hold(4, 'phone')
  expect(Option.getOrUndefined(seats.available({ ...request, controller: 'new' }))).toBeUndefined()
  expect(Option.getOrUndefined(seats.available({ ...request, controller: 'phone' }))).toBe(4)
})

it('reserves and releases seats across all twelve player slots', () => {
  const seats = new ReservedSeats()
  for (let id = 0; id < maxPlayers; id++) {
    seats.hold(id, `phone-${id}`)
  }
  expect(
    Option.getOrUndefined(seats.available({ controller: 'extra', tv: true, preferred: 0, occupied: () => false }))
  ).toBeUndefined()
  for (let id = 0; id < maxPlayers; id++) {
    expect(
      Option.getOrUndefined(
        seats.available({ controller: `phone-${id}`, tv: true, preferred: -1, occupied: () => false })
      )
    ).toBe(id)
  }
  seats.release(11)
  expect(
    Option.getOrUndefined(seats.available({ controller: 'extra', tv: true, preferred: 0, occupied: () => false }))
  ).toBe(11)
})
