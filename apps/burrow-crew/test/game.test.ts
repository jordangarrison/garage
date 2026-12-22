import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { Mine, Slime, colors, width, stepMs, rockKind, digSteps } from '../src/game'
import { levels } from '../src/levels'
import { maxPlayers } from '../src/seats'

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
  runFor(m, 1100)
  expect(Option.getOrUndefined(M.get(m.players, 0))?.at).toBe(9)
  expect(S.has(m.tunnels, width * 3 + 10)).toBe(true)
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
function playerAt(m: Mine, id: number) {
  return Option.getOrThrow(M.get(m.players, id))
}
it('protects respawns and stops when the last miner is out', () => {
  const m = new Mine()
  m.slimes = [new Slime(width + 9, 1)]
  m.input(0, 'd')
  m.input(0, '')
  m.tick()
  expect(playerAt(m, 0).hearts).toBe(3)
  runFor(m, 220)
  expect(playerAt(m, 0).hearts).toBe(2)
  runFor(m, 220)
  expect(playerAt(m, 0).hearts).toBe(2)
  playerAt(m, 0).hearts = 1
  playerAt(m, 0).shield = 0
  m.slimes = [new Slime(width + 9, 1)]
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
  M.remove(m.players, 0)
  m.input(3, 'r')
  runFor(m, 1000)
  m.input(3, 'd')
  runFor(m, 6000)
  expect(Option.getOrUndefined(M.get(m.players, 3))?.at).toBe(m.level.rescueAt)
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
  expect(playerAt(m, 0).hearts).toBe(3)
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
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(m.slimes[0]?.pressure).toBe(1)
})
it('charges one heart for simultaneous contacts and prevents walking through danger', () => {
  const m = new Mine()
  m.slimes = [new Slime(width + 10, 1), new Slime(width + 10, -1)]
  m.input(0, 'r')
  m.tick()
  expect(playerAt(m, 0).hearts).toBe(3)
  runFor(m, 220)
  expect(playerAt(m, 0).hearts).toBe(2)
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
  expect(playerAt(m, 0).hearts).toBe(3)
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
  expect(player?.at).toBe(width + 8)
  expect(player?.from).toBe(width + 9)
  expect(player?.moved).toBe(m.ticks - 7)
})

it('keeps a phone and the team score between mines, retrying from the last rescue', () => {
  const m = new Mine()
  m.join(6)
  m.nextLevel()
  expect(m.levelIndex).toBe(0)
  m.stage = 'won'
  m.score = 850
  m.nextLevel()
  expect(m.levelIndex).toBe(1)
  expect(m.level).toBe(levels[1])
  expect(m.score).toBe(850)
  expect(M.has(m.players, 6)).toBe(true)
  m.input(6, 'l')
  m.tick()
  m.score += 50
  playerAt(m, 0).hearts = 0
  m.stage = 'lost'
  m.retryLevel()
  expect(m.score).toBe(850)
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(m.levelIndex).toBe(1)
  expect(m.stage).toBe('ready')
  expect(Option.getOrUndefined(M.get(m.players, 6))?.keys).toBe('')
})

it('lets each crew rescue its animal and stops after the last mine', () => {
  const m = new Mine()
  for (const level of levels) {
    expect(m.level).toBe(level)
    m.input(0, 'l')
    m.slimes = []
    m.tick()
    expect(m.stage).toBe('rescue')
    expect(m.slimes).toHaveLength(2)
    for (const guard of m.slimes) {
      expect(S.has(m.tunnels, guard.at)).toBe(true)
      expect(guard.at).not.toBe(level.rescueAt)
    }
    for (const player of M.values(m.players)) {
      player.at = level.rescueAt
    }
    m.tick()
    expect(m.stage).toBe('won')
    m.nextLevel()
  }
  expect(m.stage).toBe('won')
  expect(m.levelIndex).toBe(levels.length - 1)
  expect(m.score).toBe(500 * levels.length)
})

it('moves swift slimes after 300 ms while ordinary slimes take 480 ms', () => {
  const m = new Mine()
  const swift = new Slime(width + 2, 1, 'swift')
  const regular = new Slime(width + 13, 1)
  m.slimes = [swift, regular]
  m.input(0, 'b')
  runFor(m, 300)
  expect(swift.at).toBe(width + 3)
  expect(regular.at).toBe(width + 13)
  runFor(m, 180)
  expect(regular.at).toBe(width + 14)
})

it('doubles a teammate’s pumping for eight seconds after collecting the bolt', () => {
  const m = new Mine()
  m.level = { ...m.level, powerAt: width + 8 }
  const target = new Slime(width + 12, 1)
  m.slimes = [target]
  m.input(1, 'rb')
  m.input(0, 'l')
  m.tick()
  expect(m.powerAvailable).toBe(false)
  expect(target.pressure).toBe(2)
  m.input(0, '')
  m.input(1, '')
  m.slimes = [new Slime(60, 1)]
  runFor(m, 7980)
  expect(m.powerTicks).toBe(1)
  m.slimes = [new Slime(width + 12, 1)]
  m.input(1, 'rb')
  m.tick()
  expect(m.powerTicks).toBe(0)
  expect(m.slimes[0]?.pressure).toBe(1)
})

it('allows the crew to skip a failed mine without banking its points or counting a rescue', () => {
  const m = new Mine()
  m.join(4)
  m.stage = 'won'
  m.score = 650
  m.nextLevel()
  m.stage = 'lost'
  m.score = 900
  playerAt(m, 0).hearts = 0
  m.nextLevel()
  expect(m.levelIndex).toBe(2)
  expect(m.score).toBe(650)
  expect(m.rescued).toBe(0)
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(M.has(m.players, 4)).toBe(true)
  m.nextLevel()
  expect(m.levelIndex).toBe(2)
})

it('holds a purple slime for a second pump even with double power', () => {
  const m = new Mine()
  m.join(1)
  m.join(2)
  const purple = new Slime(width + 10, 1, 'tough')
  m.slimes = [purple]
  m.powerTicks = 400
  m.input(0, 'rb')
  runFor(m, 3000)
  expect(m.needsPartner).toBe(true)
  expect(m.stage).toBe('dig')
  m.input(1, 'lb')
  m.tick()
  expect(m.stage).toBe('rescue')
  expect(m.score).toBe(100)
})
it('lets the last player finish pumping alone when a teammate leaves', () => {
  const m = new Mine()
  m.join(2)
  m.slimes = [new Slime(width + 10, 1, 'tough')]
  m.input(0, 'rb')
  runFor(m, 2000)
  M.remove(m.players, 2)
  m.tick()
  expect(m.stage).toBe('rescue')
})
it('waits for all three miners and protects early arrivals from guards', () => {
  const m = new Mine()
  m.join(1)
  m.join(2)
  m.stage = 'rescue'
  m.slimes = []
  const players = [...M.values(m.players)]
  for (const [index, player] of players.entries()) {
    player.at = m.level.rescueAt
    m.tick()
    expect(m.safeCount).toBe(index + 1)
    if (index < 2) {
      m.slimes = [new Slime(m.level.rescueAt, 1)]
      runFor(m, 400)
      m.slimes = []
    }
    expect(m.stage).toBe(index < 2 ? 'rescue' : 'won')
    expect(playerAt(m, 0).hearts).toBe(3)
  }
  expect(m.stage).toBe('won')
  expect(m.rescued).toBe(1)
  m.nextLevel()
  expect(m.safeCount).toBe(0)
})
it('ignores unused keyboard seats and drops disconnected phones during rescue', () => {
  const m = new Mine()
  m.join(1, false)
  m.join(2)
  m.stage = 'dig'
  m.slimes = []
  m.tick()
  expect(m.crewSize).toBe(2)
  for (const [id, p] of m.players) {
    if (id === 0) {
      p.at = m.level.rescueAt
    }
  }
  m.tick()
  expect(m.stage).toBe('rescue')
  M.remove(m.players, 2)
  m.tick()
  expect(m.stage).toBe('won')
})

it('lets teammates keep playing, revive a miner and use the surface only once for healing', () => {
  const m = new Mine()
  m.join(1)
  playerAt(m, 0).hearts = 1
  m.slimes = [new Slime(width + 9, 1)]
  m.stage = 'dig'
  runFor(m, 240)
  expect(playerAt(m, 0).hearts).toBe(0)
  expect(playerAt(m, 1).hearts).toBe(3)
  expect(m.stage).toBe('dig')
  expect(m.crewSize).toBe(1)
  m.input(1, 'u')
  runFor(m, 200)
  m.input(1, 'l')
  runFor(m, 400)
  expect(playerAt(m, 0).hearts).toBe(1)
  expect(m.crewSize).toBe(2)
  expect(m.heartVisible).toBe(false)
  expect(S.has(m.tunnels, 9)).toBe(false)
  m.input(1, '')
  runFor(m, 400)
  expect(playerAt(m, 0).hearts).toBe(1)
})
it('keeps eliminated players out through rescue and brings them back next mine', () => {
  const m = new Mine()
  m.join(1)
  playerAt(m, 0).hearts = 0
  playerAt(m, 1).hearts = 2
  m.stage = 'dig'
  m.slimes = []
  m.tick()
  expect(playerAt(m, 0).hearts).toBe(0)
  expect(playerAt(m, 1).hearts).toBe(2)
  playerAt(m, 1).at = m.level.rescueAt
  m.tick()
  expect(m.stage).toBe('won')
  m.nextLevel()
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(playerAt(m, 1).hearts).toBe(3)
})
it('turns a hunter into a newly dug tunnel and never follows onto the grass', () => {
  const m = new Mine()
  const hunter = new Slime(width * 3 + 8, -1, 'hunter')
  m.slimes = [hunter]
  m.tunnels = S.fromIterable([width + 9, width * 3 + 7, width * 3 + 8, width * 3 + 9])
  m.stage = 'dig'
  runFor(m, 480)
  expect(hunter.at).toBe(width * 3 + 7)
  m.input(0, 'd')
  m.tick()
  m.input(0, '')
  runFor(m, 1400)
  m.input(0, 'u')
  m.tick()
  expect(hunter.at).toBe(width * 2 + 9)
  m.input(0, 'u')
  runFor(m, 3000)
  expect(playerAt(m, 0).at).toBe(9)
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(hunter.at).toBeGreaterThanOrEqual(width)
})
it('protects the crew and extends pump reach while powered', () => {
  const m = new Mine()
  m.join(1)
  const target = new Slime(width + 4, 1)
  m.slimes = [target, new Slime(width + 11, 1)]
  m.powerTicks = 50
  m.input(0, 'lb')
  runFor(m, 300)
  expect(target.pressure).toBe(30)
  expect(playerAt(m, 1).hearts).toBe(3)
})

it('keeps lost hearts with the controller even if another phone takes its number', () => {
  const m = new Mine()
  m.joinController(2, 'first')
  playerAt(m, 2).hearts = 1
  m.leaveController(2, 'first')
  m.joinController(2, 'second')
  m.joinController(3, 'first')
  expect(playerAt(m, 2).hearts).toBe(3)
  expect(playerAt(m, 3).hearts).toBe(1)
  playerAt(m, 3).hearts = 0
  m.leaveController(3, 'first')
  m.joinController(3, 'first')
  m.input(3, 'l')
  m.tick()
  expect(playerAt(m, 3).hearts).toBe(0)
  expect(m.crewSize).toBe(2)
})
it('clears absent controllers’ saved hearts at each new attempt', () => {
  const m = new Mine()
  m.joinController(2, 'phone')
  playerAt(m, 2).hearts = 0
  m.leaveController(2, 'phone')
  m.stage = 'lost'
  m.retryLevel()
  m.joinController(2, 'phone')
  expect(playerAt(m, 2).hearts).toBe(3)
  playerAt(m, 2).hearts = 1
  m.leaveController(2, 'phone')
  m.stage = 'won'
  m.nextLevel()
  m.joinController(2, 'phone')
  expect(playerAt(m, 2).hearts).toBe(3)
})

it('starts the rescue clock at the first arrival and awards the remaining bonus', () => {
  const m = new Mine()
  m.join(1)
  m.stage = 'rescue'
  m.slimes = []
  m.score = 750
  runFor(m, 45_000)
  expect(m.rescueSeconds).toBe(0)
  playerAt(m, 0).at = m.level.rescueAt
  m.tick()
  runFor(m, 20_000)
  expect(m.rescueBonus).toBe(500)
  runFor(m, 2000)
  expect(m.rescueBonus).toBe(450)
  playerAt(m, 1).at = m.level.rescueAt
  m.tick()
  expect(m.score).toBe(1200)
  expect(m.stage).toBe('won')
  m.nextLevel()
  expect(m.rescueBonus).toBe(500)
  expect(m.rescueSeconds).toBe(0)
})
it('finishes one miner short when the bonus runs out without losing earned points', () => {
  const m = new Mine()
  m.join(1)
  m.join(2)
  m.stage = 'rescue'
  m.slimes = []
  m.score = 750
  playerAt(m, 0).at = m.level.rescueAt
  m.tick()
  runFor(m, 41_000)
  expect(m.rescueBonus).toBe(0)
  expect(m.stage).toBe('rescue')
  playerAt(m, 1).at = m.level.rescueAt
  m.tick()
  expect(m.stage).toBe('won')
  expect(m.score).toBe(750)
  expect(m.rescued).toBe(1)
})
it('never times out a solo explorer', () => {
  const m = new Mine()
  m.stage = 'rescue'
  m.slimes = []
  runFor(m, 60_000)
  expect(m.stage).toBe('rescue')
  playerAt(m, 0).at = m.level.rescueAt
  m.tick()
  expect(m.score).toBe(500)
})
it('takes longer to dig through harder rock textures and leaves rock intact on mid-dig reverse', () => {
  expect(rockKind(width * 2 + 5)).toBe('dirt')
  expect(rockKind(width * 5 + 5)).toBe('clay')
  expect(rockKind(width * 9 + 5)).toBe('bedrock')
  expect(rockKind(38)).toBe('boulder')
  expect(digSteps(width * 2 + 5)).toBeLessThan(digSteps(width * 5 + 5))
  expect(digSteps(width * 5 + 5)).toBeLessThan(digSteps(width * 9 + 5))
  expect(digSteps(width * 9 + 5)).toBeLessThan(digSteps(38))

  const m = new Mine()
  m.slimes = [new Slime(width * 11 + 1, 1)]
  const target = width * 2 + 9
  expect(S.has(m.tunnels, target)).toBe(false)
  m.input(0, 'd')
  runFor(m, 200)
  expect(S.has(m.tunnels, target)).toBe(false)
  // Reversing mid-dig backs out without carving the rock.
  m.input(0, 'u')
  m.tick()
  m.input(0, '')
  runFor(m, 200)
  expect(playerAt(m, 0).at).toBe(width + 9)
  expect(S.has(m.tunnels, target)).toBe(false)
  // Holding down for the full dig duration carves the tunnel.
  m.input(0, 'd')
  runFor(m, digSteps(target) * stepMs + stepMs)
  expect(S.has(m.tunnels, target)).toBe(true)
})

it('spawns all twelve players on distinct starting-tunnel cells and lets them dig together', () => {
  expect(colors).toHaveLength(maxPlayers)
  expect(new Set(colors).size).toBe(maxPlayers)

  const m = new Mine()
  m.slimes = [new Slime(width * 11 + 1, 1)]
  const spawns = new Set<number>()
  for (let id = 0; id < maxPlayers; id++) {
    m.join(id)
    const at = playerAt(m, id).at
    const row = Math.floor(at / width)
    const col = at % width
    expect(row).toBe(1)
    expect(col).toBeGreaterThanOrEqual(1)
    expect(col).toBeLessThanOrEqual(width - 2)
    expect(S.has(m.tunnels, at)).toBe(true)
    spawns.add(at)
  }
  expect(spawns.size).toBe(maxPlayers)
  expect(m.crewSize).toBe(maxPlayers)

  for (let id = 0; id < maxPlayers; id++) {
    m.input(id, 'd')
  }
  runFor(m, 800)
  for (const at of spawns) {
    expect(S.has(m.tunnels, at + width)).toBe(true)
  }
})

it('places two buried hearts in solid non-tunnel squares on every mine', () => {
  const m = new Mine()
  for (const level of levels) {
    expect(m.level).toBe(level)
    const hearts = [...m.buriedHearts]
    expect(hearts).toHaveLength(2)
    for (const at of hearts) {
      const row = Math.floor(at / width)
      const col = at % width
      expect(row).toBeGreaterThanOrEqual(2)
      expect(row).toBeLessThanOrEqual(11)
      expect(col).toBeGreaterThanOrEqual(1)
      expect(col).toBeLessThanOrEqual(width - 2)
      expect(S.has(m.tunnels, at)).toBe(false)
      expect(S.has(m.gems, at)).toBe(false)
      expect(at).not.toBe(level.powerAt)
    }
    m.stage = 'won'
    m.nextLevel()
  }
})

it('heals a hurt miner or revives an eliminated teammate when digging a buried heart', () => {
  const m = new Mine()
  m.join(1)
  m.slimes = [new Slime(width * 11 + 1, 1)]
  const target = width * 2 + 9
  const second = width * 2 + 10
  m.buriedHearts = S.fromIterable([target, second])

  // Hurt miner digs a buried heart and heals themselves.
  playerAt(m, 0).hearts = 2
  playerAt(m, 1).hearts = 2
  m.input(0, 'd')
  runFor(m, digSteps(target) * stepMs + stepMs)
  expect(S.has(m.buriedHearts, target)).toBe(false)
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(playerAt(m, 0).shield).toBeGreaterThan(0)
  expect(playerAt(m, 1).hearts).toBe(2)
  expect(m.heartAvailable).toBe(true)

  // Digging another buried heart revives an eliminated teammate first.
  playerAt(m, 0).hearts = 0
  playerAt(m, 1).hearts = 2
  m.input(0, '')
  m.input(1, 'd')
  runFor(m, digSteps(second) * stepMs + stepMs)
  expect(S.has(m.buriedHearts, second)).toBe(false)
  expect(playerAt(m, 0).hearts).toBe(1)
  expect(playerAt(m, 0).shield).toBeGreaterThan(0)
  expect(playerAt(m, 1).hearts).toBe(2)
})

it('awards 100 bonus points when digging a buried heart at full crew hearts', () => {
  const m = new Mine()
  m.join(1)
  m.slimes = [new Slime(width * 11 + 1, 1)]
  const target = width * 2 + 9
  m.buriedHearts = S.fromIterable([target])
  const beforeScore = m.score
  m.input(0, 'd')
  runFor(m, digSteps(target) * stepMs + stepMs)
  expect(S.has(m.buriedHearts, target)).toBe(false)
  expect(m.score).toBe(beforeScore + 100)
  expect(playerAt(m, 0).hearts).toBe(3)
  expect(playerAt(m, 1).hearts).toBe(3)
})
