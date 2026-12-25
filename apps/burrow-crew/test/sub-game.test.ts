import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { Submarine, stations, subLevels, subStepMs } from '../src/sub-game'

function runFor(s: Submarine, ms: number): void {
  for (let elapsed = 0; elapsed < ms; elapsed += subStepMs) {
    s.tick()
  }
}

function playerAt(s: Submarine, id: number) {
  return Option.getOrThrow(M.get(s.players, id))
}

it('starts in ready state with 5 ocean zones and begins playing on first input', () => {
  const s = new Submarine()
  expect(subLevels.length).toBeGreaterThanOrEqual(5)
  expect(s.stage).toBe('ready')
  expect(s.hull).toBe(s.maxHull)
  expect(s.level.name).toBe('Coral Reef')
  expect(s.level.animal).toBe('turtle')
  s.tick()
  expect(s.ticks).toBe(0)

  s.input(0, 'r')
  expect(s.stage).toBe('play')
  s.tick()
  expect(s.ticks).toBe(1)
  expect(s.goalText()).toContain('crystal cages')
})

it('lets a crew member walk to the helm and steer the submarine', () => {
  const s = new Submarine()
  const startX = s.subX
  // Walk right to the helm station
  s.input(0, 'r')
  runFor(s, 600)
  expect(playerAt(s, 0).x).toBeGreaterThan(15)

  // Hold action + right to pilot the sub forward
  s.input(0, 'rb')
  runFor(s, 600)
  expect(playerAt(s, 0).station).toBe('helm')
  expect(s.subX).toBeGreaterThan(startX + 20)
})

it('aims the shield arc to block hazards and protects the hull', () => {
  const s = new Submarine()
  s.input(0, 'u')
  runFor(s, 400)
  // Operate shield and aim right (angle = 0)
  s.input(0, 'rb')
  runFor(s, 300)
  expect(playerAt(s, 0).station).toBe('shield')
  expect(s.shieldActive).toBe(true)

  // Place a jellyfish colliding from the right (covered by shield)
  s.hazards = [
    {
      x: s.subX + 44,
      y: s.subY,
      vx: -1,
      vy: 0,
      hp: 2,
      maxHp: 2,
      radius: 13,
      kind: 'jelly',
      phase: 0,
    },
  ]
  const hullBefore = s.hull
  const scoreBefore = s.score
  s.tick()

  expect(s.hull).toBe(hullBefore)
  expect(s.score).toBeGreaterThan(scoreBefore)
  expect(s.shieldFlashTicks).toBeGreaterThan(0)
})

it('fires bubble cannon bolts to crack crystal cages and pop hazards', () => {
  const s = new Submarine()
  // Move player to cannon station
  playerAt(s, 0).x = stations.cannon.x
  playerAt(s, 0).y = stations.cannon.y

  // Place a crystal cage directly to the right of the sub
  s.cages = [{ x: s.subX + 90, y: s.subY, hp: 2, maxHp: 2 }]
  s.hazards = []

  s.input(0, 'rb')
  runFor(s, 1000)

  expect(playerAt(s, 0).station).toBe('cannon')
  expect(s.cages).toHaveLength(0)
  expect(s.rescueUnlocked).toBe(true)
  expect(s.score).toBeGreaterThanOrEqual(100)
})

it('repairs hull leaks and charges turbo boost at the wrench station', () => {
  const s = new Submarine()
  s.input(0, 'l')
  // Simulate an unshielded hit from behind (left side, opposite default shield angle 0)
  s.hazards = [
    {
      x: s.subX - 44,
      y: s.subY,
      vx: 1,
      vy: 0,
      hp: 2,
      maxHp: 2,
      radius: 14,
      kind: 'rock',
      phase: 0,
    },
  ]
  s.tick()
  expect(s.hull).toBe(s.maxHull - 1)
  expect(s.leaks).toHaveLength(1)

  // Move to wrench and hold action to repair & boost
  s.hazards = []
  playerAt(s, 0).x = stations.wrench.x
  playerAt(s, 0).y = stations.wrench.y
  s.input(0, 'b')
  runFor(s, 1600)

  expect(playerAt(s, 0).station).toBe('wrench')
  expect(s.hull).toBe(s.maxHull)
  expect(s.leaks).toHaveLength(0)
  expect(s.turboTicks).toBeGreaterThan(0)
})

it('loses when hull reaches zero and supports retry, rescue win, nextLevel, and resetCampaign', () => {
  const s = new Submarine()
  s.input(0, 'r')
  s.hull = 1
  s.invulnTicks = 0
  s.hazards = [
    {
      x: s.subX - 44,
      y: s.subY,
      vx: 1,
      vy: 0,
      hp: 2,
      maxHp: 2,
      radius: 14,
      kind: 'rock',
      phase: 0,
    },
  ]
  s.tick()
  expect(s.stage).toBe('lost')
  expect(s.hull).toBe(0)

  // Retry resets hull and stage
  s.retryLevel()
  expect(s.stage).toBe('ready')
  expect(s.hull).toBe(s.maxHull)

  // Crack all cages and swim to the rescue animal
  s.input(0, 'r')
  s.cages = []
  s.hazards = []
  s.subX = s.level.rescue.x
  s.subY = s.level.rescue.y
  s.tick()
  expect(s.stage).toBe('won')
  expect(s.rescued).toBe(1)
  expect(s.score).toBe(500)
  expect(s.goalText()).toContain('turtle')

  // Advance to level 2 keeping score
  s.nextLevel()
  expect(s.levelIndex).toBe(1)
  expect(s.level.name).toBe('Kelp Forest')
  expect(s.score).toBe(500)
  expect(s.stage).toBe('ready')

  // Reset campaign goes back to level 0
  s.resetCampaign()
  expect(s.levelIndex).toBe(0)
  expect(s.score).toBe(0)
  expect(s.rescued).toBe(0)
})

it('supports multiplayer controllers operating different stations simultaneously', () => {
  const s = new Submarine()
  s.joinController(1, 'phone-a')
  s.joinController(2, 'phone-b')

  playerAt(s, 0).x = stations.helm.x
  playerAt(s, 0).y = stations.helm.y
  playerAt(s, 1).x = stations.shield.x
  playerAt(s, 1).y = stations.shield.y
  playerAt(s, 2).x = stations.wrench.x
  playerAt(s, 2).y = stations.wrench.y

  s.input(0, 'rb')
  s.input(1, 'ub')
  s.input(2, 'b')
  runFor(s, 200)

  expect(playerAt(s, 0).station).toBe('helm')
  expect(playerAt(s, 1).station).toBe('shield')
  expect(playerAt(s, 2).station).toBe('wrench')
  expect(s.turboTicks).toBeGreaterThan(0)

  // Disconnecting and reconnecting a controller preserves its seat position
  s.leaveController(2, 'phone-b')
  expect(M.has(s.players, 2)).toBe(false)
  s.joinController(2, 'phone-b')
  expect(M.has(s.players, 2)).toBe(true)
  expect(playerAt(s, 2).station).toBe('wrench')
})
