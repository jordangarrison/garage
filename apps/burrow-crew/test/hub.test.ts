import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { actionForGame, games, getGame, isGameId, nextGame, parseAction } from '../src/hub'

it('lists Burrow Crew and Submarine Crew with distinct ids and descriptions', () => {
  expect(Arr.map(games, (g) => g.id)).toEqual(['burrow', 'sub', 'island'])
  expect(getGame('burrow')).toMatchObject({
    id: 'burrow',
    title: 'Burrow Crew',
    description: 'Dig tunnels, pump slimes, rescue animals!',
  })
  expect(getGame('sub')).toMatchObject({
    id: 'sub',
    title: 'Submarine Crew',
    description: 'Pilot one giant sub together: steer, shield, blast & repair!',
  })
})

it('validates game ids and cycles between games', () => {
  expect(isGameId('burrow')).toBe(true)
  expect(isGameId('sub')).toBe(true)
  expect(isGameId('other')).toBe(false)
  expect(nextGame('burrow')).toBe('sub')
  expect(nextGame('sub')).toBe('island')
  expect(nextGame('island')).toBe('burrow')
})

it('returns dynamic phone action labels and hints for each game', () => {
  expect(actionForGame('burrow')).toEqual({ label: 'Pump', hint: 'Hold to pump' })
  expect(actionForGame('sub')).toEqual({ label: 'Use', hint: 'Hold at station' })
})

it('parses valid controller action labels and rejects unknown values', () => {
  expect(Option.getOrUndefined(parseAction('Pump'))).toEqual({ label: 'Pump', hint: 'Hold to pump' })
  expect(Option.getOrUndefined(parseAction('Use'))).toEqual({ label: 'Use', hint: 'Hold at station' })
  expect(Option.isNone(parseAction('Blast'))).toBe(true)
  expect(Option.isNone(parseAction(''))).toBe(true)
})
