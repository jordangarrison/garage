import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'

import { levels } from './levels'
import type { Level } from './levels'

export const colors = ['#ffcf44', '#53edff', '#fd86bf', '#acff72', '#bc99ff', '#ff8851', '#fff']
export const stepMs = 20
export const walkSteps = 10
const powerDuration = 8000 / stepMs
export const burstSteps = 6
const graceSteps = 11
export const width = 19
export const height = 13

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
function miner(id: number) {
  const at = width + 9 + (id % 2 === 0 ? -id : id + 1)
  return {
    at,
    from: at,
    moved: -walkSteps,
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
  powerTicks = 0
  powerAvailable = true
  gems = S.empty<number>()
  slimes: Array<Slime> = []
  hearts = 3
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
    this.tunnels = S.fromIterable(this.level.tunnels)
    this.gems = S.fromIterable(this.level.gems)
    this.slimes = Arr.map(this.level.enemies, ({ at, delta, kind }) => new Slime(at, delta, kind))
    this.hoses = []
    this.pops = []
    this.powerTicks = 0
    this.powerAvailable = true
    this.stage = 'ready'
    this.ticks = 0
    this.hearts = 3
    this.score = this.startingScore
    for (const [id, p] of this.players) {
      Object.assign(p, miner(id))
    }
  }
  join(id: number) {
    if (!M.has(this.players, id)) {
      M.set(this.players, id, miner(id))
    }
  }
  input(id: number, keys: string) {
    this.join(id)
    const p = Option.getOrUndefined(M.get(this.players, id))
    if (p !== undefined) {
      p.keys = keys
    }
    if (keys !== '' && this.stage === 'ready') {
      this.stage = 'dig'
    }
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
        for (let i = 0; i < 3; i++) {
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
      if (travel < walkSteps) {
        if (dir !== undefined) {
          const moving = p.at - p.from
          if (dir === -moving) {
            // Swap endpoints and preserve the current position on screen.
            const previous = p.from
            p.from = p.at
            p.at = previous
            p.moved = this.ticks - (walkSteps - travel)
            p.turn = 0
          } else {
            p.turn = dir === moving ? 0 : dir
          }
        }
        continue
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
      p.from = p.at
      p.at = to
      p.face = move
      p.moved = this.ticks
      S.add(this.tunnels, p.at)
      if (this.powerAvailable && p.at === this.level.powerAt) {
        this.powerAvailable = false
        this.powerTicks = powerDuration
      }
      if (S.has(this.gems, p.at)) {
        S.remove(this.gems, p.at)
        this.score += 50
      }
    }
    this.slimes = Arr.filter(this.slimes, (s) => {
      if (this.powerTicks > 0) {
        s.pumps *= 2
      }
      s.pressure = Math.max(0, s.pressure + (s.pumps > 0 ? s.pumps : -1))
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
        Object.assign(p, miner(id), { shield: 96 })
        if (--this.hearts === 0) {
          this.stage = 'lost'
          return
        }
      }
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
        Object.assign(p, miner(id), { shield: 60 })
      }
      return
    }
    for (const s of this.slimes) {
      if (s.pressure > 0) {
        continue
      }
      const before = s.at
      if (this.ticks % s.patrolSteps === 0) {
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
        if (p.shield === 0 && (p.at === before || p.at === s.at)) {
          if (p.contacts.length === 0) {
            p.danger = this.ticks
          }
          if (!Arr.contains(p.contacts, s)) {
            p.contacts.push(s)
          }
        }
      }
    }
    if (
      this.stage === 'rescue' &&
      Arr.some(
        [...M.values(this.players)],
        (p) => p.at === this.level.rescueAt && this.ticks - p.moved >= walkSteps && p.contacts.length === 0
      )
    ) {
      this.score += 500
      this.rescued++
      this.stage = 'won'
    }
  }
}
