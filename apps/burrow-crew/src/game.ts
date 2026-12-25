import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'

import { levels } from './levels'
import type { Level } from './levels'

export const colors = [
  '#ffcf44',
  '#53edff',
  '#fd86bf',
  '#acff72',
  '#bc99ff',
  '#ff8851',
  '#fff',
  '#ff5469',
  '#3ee8b5',
  '#ffd1a9',
  '#78a6ff',
  '#e6ff5c',
]
export const stepMs = 20
export const walkSteps = 10
export type RockKind = 'dirt' | 'clay' | 'bedrock' | 'boulder'
export const rockSteps: Record<RockKind, number> = {
  dirt: 14,
  clay: 20,
  bedrock: 28,
  boulder: 36,
}
const powerDuration = 8000 / stepMs
export const burstSteps = 6
const graceSteps = 11
const rescueGraceSeconds = 20
const rescueReward = 500
const penaltyPerSecond = 25
export const width = 19
export const height = 13
export const heartAt = 9

export function rockKind(at: number): RockKind {
  if (at % 17 === 4 || at % 23 === 2) {
    return 'boulder'
  }
  const row = Math.floor(at / width)
  if (row < 4) {
    return 'dirt'
  }
  return row < 8 ? 'clay' : 'bedrock'
}

export function digSteps(at: number): number {
  return rockSteps[rockKind(at)]
}

const directions = M.fromIterable<string, number>([
  ['l', -1],
  ['r', 1],
  ['u', -width],
  ['d', width],
])
function next(at: number, delta: number): number {
  const to = at + delta
  return to < 0 || to >= width * height || Math.abs((to % width) - (at % width)) > 1 ? at : to
}
function miner(id: number, active = true) {
  const offset = id === 0 ? 0 : Math.ceil(id / 2) * (id % 2 === 1 ? 1 : -1)
  const at = width + 9 + offset
  return {
    at,
    from: at,
    hearts: 3,
    safe: false,
    active,
    moved: -walkSteps,
    stepSteps: walkSteps,
    turn: 0,
    danger: 0,
    face: width,
    keys: '',
    shield: 0,
    contacts: Array<Slime>(),
  }
}
type Kind = Level['enemies'][number]['kind']
export class Slime {
  at: number
  from: number
  moved: number
  patrolSteps: number
  delta: number
  pressure = 0
  pumps = 0
  capacity: number
  kind: Kind
  constructor(at: number, delta: number, kind: Kind = 'regular') {
    this.at = at
    this.from = at
    this.delta = delta
    this.kind = kind
    this.capacity = kind === 'tough' ? 84 : 48
    this.patrolSteps = kind === 'swift' ? 15 : 24
    this.moved = -this.patrolSteps
  }
}
export class Mine {
  players = M.empty<number, ReturnType<typeof miner>>()
  tunnels = S.empty<number>()
  hoses: Array<{ start: number; end: number }> = []
  pops: Array<{ at: number; tick: number }> = []
  levelIndex = 0
  level: Level = levels[0]
  private startingScore = 0
  private waitingTicks = 0
  private disconnected = M.empty<string, { hearts: number; safe: boolean }>()
  powerTicks = 0
  heartAvailable = true
  powerAvailable = true
  gems = S.empty<number>()
  buriedHearts = S.empty<number>()
  slimes: Array<Slime> = []
  rescued = 0
  score = 0
  ticks = 0
  stage: 'ready' | 'dig' | 'rescue' | 'won' | 'lost' = 'ready'
  constructor() {
    this.join(0)
    this.resetLevel()
  }
  checkpoint() {
    const won = this.stage === 'won'
    return (
      this.levelIndex +
      ':' +
      (won ? this.score : this.startingScore) +
      ':' +
      this.rescued +
      ':' +
      (won ? 'won' : 'ready')
    )
  }
  restore(index: number, score: number, rescued: number, won: boolean) {
    const level = levels[index]
    if (
      level === undefined ||
      !Number.isSafeInteger(score) ||
      score < 0 ||
      !Number.isSafeInteger(rescued) ||
      rescued < Number(won) ||
      rescued > index + Number(won)
    ) {
      return false
    }
    this.levelIndex = index
    this.level = level
    this.startingScore = score
    this.rescued = rescued
    this.resetLevel()
    if (won) {
      this.stage = 'won'
      this.slimes = []
    }
    return true
  }
  nextLevel() {
    const nextMine = levels[this.levelIndex + 1]
    if ((this.stage !== 'won' && this.stage !== 'lost') || nextMine === undefined) {
      return
    }
    this.levelIndex++
    this.level = nextMine
    if (this.stage === 'won') {
      this.startingScore = this.score
    }
    this.resetLevel()
  }
  retryLevel() {
    if (this.stage === 'lost') {
      this.resetLevel()
    }
  }
  private resetLevel() {
    M.clear(this.disconnected)
    this.waitingTicks = 0
    this.tunnels = S.fromIterable(this.level.tunnels)
    this.gems = S.fromIterable(this.level.gems)
    this.buriedHearts = this.placeBuriedHearts()
    this.slimes = Arr.map(this.level.enemies, ({ at, delta, kind }) => new Slime(at, delta, kind))
    this.hoses = []
    this.pops = []
    this.powerTicks = 0
    this.heartAvailable = true
    this.powerAvailable = true
    this.stage = 'ready'
    this.ticks = 0
    this.score = this.startingScore
    for (const [id, p] of this.players) {
      Object.assign(p, miner(id, p.active))
    }
  }
  get rescueSeconds() {
    return Math.floor((this.waitingTicks * stepMs) / 1000)
  }
  get rescueBonus() {
    const overdue = Math.max(0, this.rescueSeconds - rescueGraceSeconds)
    return Math.max(0, rescueReward - penaltyPerSecond * overdue)
  }
  get bonusCountdown() {
    return Math.max(0, rescueGraceSeconds - this.rescueSeconds)
  }
  get heartVisible() {
    return (
      this.heartAvailable &&
      this.stage !== 'lost' &&
      Arr.some([...M.values(this.players)], (p) => p.active && !p.safe && p.hearts < 3)
    )
  }
  get remainingHearts() {
    let total = 0
    for (const p of M.values(this.players)) {
      total += p.hearts
    }
    return total
  }
  private placeBuriedHearts() {
    const chosen = S.empty<number>()
    const bands: ReadonlyArray<readonly [number, number]> = [
      [2, 6],
      [7, 11],
    ]
    for (const [bandIndex, [minRow, maxRow]] of bands.entries()) {
      const candidates: Array<number> = []
      for (let row = minRow; row <= maxRow; row++) {
        for (let col = 1; col < width - 1; col++) {
          const at = row * width + col
          if (!S.has(this.tunnels, at) && !S.has(this.gems, at) && at !== this.level.powerAt && !S.has(chosen, at)) {
            candidates.push(at)
          }
        }
      }
      if (candidates.length > 0) {
        const pick = candidates[(this.levelIndex * 17 + bandIndex * 11 + 5) % candidates.length]
        if (pick !== undefined) {
          S.add(chosen, pick)
        }
      }
    }
    return chosen
  }
  private collectBuriedHeart(p: ReturnType<typeof miner>) {
    if (!S.has(this.buriedHearts, p.at)) {
      return
    }
    S.remove(this.buriedHearts, p.at)
    this.pops.push({ at: p.at, tick: this.ticks })
    let fewest = 3
    for (const player of M.values(this.players)) {
      if (player.active && !player.safe) {
        fewest = Math.min(fewest, player.hearts)
      }
    }
    if (fewest >= 3) {
      this.score += 100
      return
    }
    const target =
      p.active && !p.safe && p.hearts === fewest
        ? p
        : Option.getOrUndefined(
            Arr.findFirst(
              [...M.values(this.players)],
              (player) => player.active && !player.safe && player.hearts === fewest
            )
          )
    if (target !== undefined) {
      target.hearts++
      target.shield = 96
      target.contacts = []
    }
  }
  private healCrew() {
    let fewest = 3
    for (const p of M.values(this.players)) {
      if (p.active && !p.safe) {
        fewest = Math.min(fewest, p.hearts)
      }
    }
    for (const p of M.values(this.players)) {
      if (p.active && !p.safe && p.hearts === fewest && fewest < 3) {
        this.heartAvailable = false
        p.hearts++
        p.shield = 96
        p.contacts = []
        return
      }
    }
  }
  get crewSize() {
    let count = 0
    for (const p of M.values(this.players)) {
      if (p.active && p.hearts > 0) {
        count++
      }
    }
    return count
  }
  get safeCount() {
    let count = 0
    for (const p of M.values(this.players)) {
      if (p.safe) {
        count++
      }
    }
    return count
  }
  get needsPartner() {
    return (
      this.stage === 'dig' &&
      this.crewSize > 1 &&
      Arr.some(this.slimes, (s) => s.kind === 'tough' && s.pressure === s.capacity - 1)
    )
  }
  join(id: number, active = true) {
    if (!M.has(this.players, id)) {
      M.set(this.players, id, miner(id, active))
    }
  }
  leaveController(id: number, controller: string) {
    const player = Option.getOrUndefined(M.get(this.players, id))
    if (player !== undefined) {
      M.set(this.disconnected, controller, { hearts: player.hearts, safe: player.safe })
      M.remove(this.players, id)
    }
  }
  joinController(id: number, controller: string) {
    const saved = Option.getOrUndefined(M.get(this.disconnected, controller))
    M.remove(this.disconnected, controller)
    M.set(this.players, id, { ...miner(id), ...saved })
  }
  input(id: number, keys: string) {
    this.join(id)
    const p = Option.getOrUndefined(M.get(this.players, id))
    if (p !== undefined) {
      p.active ||= keys !== ''
      p.keys = keys
    }
    if (keys !== '' && this.stage === 'ready') {
      this.stage = 'dig'
    }
  }
  // Search outwards from the crew. The first route to the hunter is shortest.
  private hunt(slime: Slime) {
    const queue = Array<number>()
    for (const p of M.values(this.players)) {
      if (
        p.active &&
        p.hearts > 0 &&
        !p.safe &&
        p.at >= width &&
        p.at !== slime.at &&
        p.shield === 0 &&
        this.powerTicks === 0
      ) {
        queue.push(p.at)
      }
    }
    const seen = S.fromIterable(queue)
    for (const at of queue) {
      for (const delta of [-1, 1, -width, width]) {
        const to = next(at, delta)
        if (to === slime.at) {
          return at - slime.at
        }
        if (S.has(this.tunnels, to) && !S.has(seen, to)) {
          S.add(seen, to)
          queue.push(to)
        }
      }
    }
    return slime.delta
  }
  tick() {
    if (this.stage !== 'dig' && this.stage !== 'rescue') {
      return
    }
    this.ticks++
    this.powerTicks = Math.max(0, this.powerTicks - 1)
    this.hoses = []
    this.pops = Arr.filter(this.pops, (p) => this.ticks - p.tick < burstSteps)
    for (const s of this.slimes) {
      s.pumps = 0
    }
    for (const p of M.values(this.players)) {
      if (!p.active || p.safe || p.hearts === 0) {
        continue
      }
      const travel = this.ticks - p.moved
      p.shield = Math.max(0, p.shield - 1)
      const dir = Option.getOrUndefined(M.get(directions, p.keys[0] ?? ''))
      if (dir !== undefined) {
        p.face = dir
      }
      if (/b/.test(p.keys)) {
        p.turn = 0
        let at = p.at
        const touching = Option.getOrUndefined(Arr.findFirst(this.slimes, (s) => s.at === at))
        if (touching !== undefined) {
          touching.pumps++
          continue
        }
        const crossed = p.contacts[0]
        if (crossed !== undefined) {
          p.face = crossed.at - p.at
        }
        for (let i = 0; i < (this.powerTicks > 0 ? 6 : 3); i++) {
          const to = next(at, p.face)
          if (to === at || !S.has(this.tunnels, to)) {
            break
          }
          at = to
          const target = Option.getOrUndefined(Arr.findFirst(this.slimes, (s) => s.at === at))
          if (target !== undefined) {
            target.pumps++
            break
          }
        }
        this.hoses.push({ start: p.at, end: at })
        continue
      }
      if (p.contacts.length > 0 || (this.stage === 'rescue' && p.at === this.level.rescueAt)) {
        continue
      }
      if (travel < p.stepSteps) {
        if (dir !== undefined) {
          const moving = p.at - p.from
          if (dir === -moving) {
            // Swap endpoints and preserve the current position on screen.
            const previous = p.from
            const progress = travel / p.stepSteps
            p.from = p.at
            p.at = previous
            p.stepSteps = walkSteps
            p.moved = this.ticks - Math.round((1 - progress) * walkSteps)
            p.turn = 0
          } else {
            p.turn = dir === moving ? 0 : dir
          }
        }
        continue
      }
      if (p.at >= width && !S.has(this.tunnels, p.at)) {
        S.add(this.tunnels, p.at)
        if (this.powerAvailable && p.at === this.level.powerAt) {
          this.powerAvailable = false
          this.powerTicks = powerDuration
          for (const teammate of M.values(this.players)) {
            teammate.contacts = []
          }
        }
        if (S.has(this.gems, p.at)) {
          S.remove(this.gems, p.at)
          this.score += 50
        }
        this.collectBuriedHeart(p)
      }
      const move = dir ?? p.turn
      p.turn = 0
      if (move === 0) {
        continue
      }
      const to = next(p.at, move)
      if (to === p.at) {
        continue
      }
      const digging = to >= width && !S.has(this.tunnels, to)
      p.from = p.at
      p.at = to
      p.face = move
      p.moved = this.ticks
      p.stepSteps = digging ? digSteps(to) : walkSteps
      if (p.at === heartAt && this.heartAvailable) {
        this.healCrew()
      }
      if (!digging) {
        if (this.powerAvailable && p.at === this.level.powerAt) {
          this.powerAvailable = false
          this.powerTicks = powerDuration
          for (const teammate of M.values(this.players)) {
            teammate.contacts = []
          }
        }
        if (S.has(this.gems, p.at)) {
          S.remove(this.gems, p.at)
          this.score += 50
        }
        this.collectBuriedHeart(p)
      }
    }
    const teamDig = this.stage === 'dig' && this.crewSize > 1
    this.slimes = Arr.filter(this.slimes, (s) => {
      const needsHelp = teamDig && s.kind === 'tough' && s.pumps < 2
      if (this.powerTicks > 0) {
        s.pumps *= 2
      }
      s.pressure = Math.max(0, s.pressure + (s.pumps > 0 ? s.pumps : -1))
      if (needsHelp) {
        s.pressure = Math.min(s.pressure, s.capacity - 1)
      }
      if (s.pressure < s.capacity) {
        return true
      }
      this.pops.push({ at: s.at, tick: this.ticks })
      this.score += 100
      return false
    })
    // Give the whole crew time to pump before resolving a collision.
    for (const [id, p] of this.players) {
      p.contacts = Arr.filter(p.contacts, (s) => s.pressure === 0)
      if (p.contacts.length > 0 && this.ticks - p.danger >= graceSteps) {
        Object.assign(p, miner(id), { hearts: p.hearts - 1, shield: 96 })
      }
    }
    if (this.crewSize === 0 && Arr.some([...M.values(this.players)], (p) => p.active)) {
      this.stage = 'lost'
      return
    }
    if (this.stage === 'dig' && this.slimes.length === 0) {
      this.stage = 'rescue'
      if (this.levelIndex === 0) {
        this.slimes = [new Slime(214, 1), new Slime(110, -width, 'tough')]
        for (let x = 2; x <= 11; x++) {
          S.add(this.tunnels, 209 + x)
        }
      } else {
        const guards = Arr.take(
          Arr.filter(this.level.enemies, (e) => e.at !== this.level.rescueAt),
          2
        )
        this.slimes = Arr.map(guards, ({ at, delta, kind }) => new Slime(at, delta, kind))
      }
      for (const [id, p] of this.players) {
        Object.assign(p, miner(id, p.active), { hearts: p.hearts, shield: 60 })
      }
      return
    }
    for (const s of this.slimes) {
      if (s.pressure > 0) {
        continue
      }
      const before = s.at
      if (this.ticks % s.patrolSteps === 0) {
        if (s.kind === 'hunter') {
          s.delta = this.hunt(s)
        }
        const to = next(s.at, s.delta)
        if (to === s.at || !S.has(this.tunnels, to)) {
          s.delta *= -1
        }
        const step = next(s.at, s.delta)
        if (S.has(this.tunnels, step)) {
          s.from = s.at
          s.moved = this.ticks
          s.at = step
        }
      }
      for (const p of M.values(this.players)) {
        if (
          p.active &&
          p.hearts > 0 &&
          !p.safe &&
          this.powerTicks === 0 &&
          p.shield === 0 &&
          (p.at === before || p.at === s.at)
        ) {
          if (p.contacts.length === 0) {
            p.danger = this.ticks
          }
          if (!Arr.contains(p.contacts, s)) {
            p.contacts.push(s)
          }
        }
      }
    }
    if (this.stage !== 'rescue') {
      return
    }
    if (this.safeCount > 0 && this.crewSize > 1) {
      this.waitingTicks++
    }
    for (const p of M.values(this.players)) {
      if (
        p.active &&
        p.hearts > 0 &&
        p.at === this.level.rescueAt &&
        this.ticks - p.moved >= walkSteps &&
        p.contacts.length === 0
      ) {
        p.safe = true
      }
    }
    const waiting = this.crewSize - this.safeCount
    if (this.safeCount > 0 && (waiting === 0 || (waiting === 1 && this.rescueBonus === 0))) {
      this.score += this.rescueBonus
      this.rescued++
      this.stage = 'won'
    }
  }
}
