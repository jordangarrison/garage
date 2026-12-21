import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { Mine, Slime, width, panda, stepMs } from '../src/game'

function runFor(m: Mine, ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += stepMs) {
    m.tick()
  }
}
it('waits for input, digs together and keeps miners inside the mine', () => {
  const m = new Mine()
  m.tick()
  expect(m.ticks).toBe(0)
  m.input(0, 'u')
  m.input(1, 'd')
  runFor(m, 400)
  expect(Option.getOrUndefined(M.get(m.players, 0))?.at).toBe(9)
  expect(S.has(m.tunnels, width * 3 + 11)).toBe(true)
})
it('blocks hoses through soil and requires sustained pumping', () => {
  const m = new Mine()
  m.slimes = [new Slime(width * 3 + 9, 1), new Slime(width + 12, 1)]
  m.input(0, 'b')
  m.tick()
  expect(m.slimes).toHaveLength(2)
  expect(m.slimes[0]?.pressure).toBe(0)
  m.input(1, 'rb')
  m.tick()
  expect(m.score).toBe(0)
  runFor(m, 940)
  expect(m.score).toBe(100)
  expect(m.slimes).toHaveLength(1)
})
it('shares hearts, protects respawns and stops at game over', () => {
  const m = new Mine()
  m.slimes = [new Slime(width + 9, 1)]
  m.input(0, 'd')
  m.input(0, '')
  m.tick()
  expect(m.hearts).toBe(3)
  runFor(m, 220)
  expect(m.hearts).toBe(2)
  runFor(m, 220)
  expect(m.hearts).toBe(2)
  m.hearts = 1
  m.input(1, 'l')
  m.tick()
  expect(m.stage).toBe('dig')
  runFor(m, 220)
  expect(m.stage).toBe('lost')
  const stopped = m.ticks
  m.tick()
  expect(m.ticks).toBe(stopped)
})
it('unlocks a rescue and lets a phone player reach the panda', () => {
  const m = new Mine()
  m.slimes = [new Slime(width + 10, 1)]
  m.input(0, 'rb')
  runFor(m, 960)
  expect(m.stage).toBe('rescue')
  m.input(3, 'r')
  runFor(m, 600)
  m.input(3, 'd')
  runFor(m, 2020)
  expect(Option.getOrUndefined(M.get(m.players, 3))?.at).toBe(panda)
  expect(m.stage).toBe('won')
  expect(m.score).toBeGreaterThanOrEqual(600)
})

it('deflates when released and lets two miners share a tough slime', () => {
  const m = new Mine()
  const tough = new Slime(width + 10, 1, 'tough')
  m.slimes = [tough]
  m.input(0, 'rb')
  m.tick()
  m.tick()
  m.input(0, '')
  m.tick()
  expect(tough.pressure).toBe(1)
  m.input(0, 'rb')
  m.input(1, 'lb')
  runFor(m, 820)
  expect(tough.pressure).toBe(83)
  expect(m.stage).toBe('dig')
  m.tick()
  expect(m.stage).toBe('rescue')
  expect(m.score).toBe(100)
})

it('lets a miner start pumping at the end of the grace period after walking into a slime', () => {
  const m = new Mine()
  const slime = new Slime(width + 10, 1)
  m.slimes = [slime]
  m.input(0, 'r')
  runFor(m, 220)
  m.input(0, 'b')
  m.tick()
  m.tick()
  expect(m.hearts).toBe(3)
  expect(slime.pressure).toBe(2)
})
it('lets a teammate pump during the contact grace period', () => {
  const m = new Mine()
  m.slimes = [new Slime(width + 10, 1)]
  m.input(0, 'r')
  m.tick()
  m.input(0, '')
  runFor(m, 200)
  m.input(1, 'lb')
  m.tick()
  expect(m.hearts).toBe(3)
  expect(m.slimes[0]?.pressure).toBe(1)
})
it('charges one heart for simultaneous contacts and prevents walking through danger', () => {
  const m = new Mine()
  m.slimes = [new Slime(width + 10, 1), new Slime(width + 10, -1)]
  m.input(0, 'r')
  m.tick()
  expect(m.hearts).toBe(3)
  runFor(m, 220)
  expect(m.hearts).toBe(2)
  expect(Option.getOrUndefined(M.get(m.players, 0))?.at).toBe(width + 9)
})

it('catches a slime that crossed the miner on its movement tick', () => {
  const m = new Mine()
  const slime = new Slime(width + 10, -1)
  m.slimes = [slime]
  m.ticks = 23
  m.input(0, 'r')
  m.tick()
  expect(slime.at).toBe(width + 9)
  m.input(0, 'rb')
  m.tick()
  expect(m.hearts).toBe(3)
  expect(slime.pressure).toBe(1)
})

it('starts immediately and moves five cells in one second', () => {
  const m = new Mine()
  m.input(0, 'r')
  m.tick()
  expect(Option.getOrUndefined(M.get(m.players, 0))?.at).toBe(width + 10)
  runFor(m, 980)
  expect(Option.getOrUndefined(M.get(m.players, 0))?.at).toBe(width + 14)
})
it('buffers a brief turn until the next intersection without an extra step', () => {
  const m = new Mine()
  m.input(0, 'r')
  runFor(m, 100)
  m.input(0, 'd')
  m.tick()
  m.input(0, '')
  runFor(m, 400)
  expect(Option.getOrUndefined(M.get(m.players, 0))?.at).toBe(width * 2 + 10)
})
it('immediately reverses a moving phone player without jumping or waiting for the next cell', () => {
  const m = new Mine()
  m.input(2, 'r')
  runFor(m, 60)
  m.input(2, 'l')
  m.tick()
  const player = Option.getOrUndefined(M.get(m.players, 2))
  expect(player?.at).toBe(width + 7)
  expect(player?.from).toBe(width + 8)
  expect(player?.moved).toBe(m.ticks - 7)
})
