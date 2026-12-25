import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

export const subStepMs = 20
export const worldWidth = 860
export const worldHeight = 480
export const viewWidth = 304
export const viewHeight = 240
export const subRadiusX = 46
export const subRadiusY = 28
export const stationRadius = 13

export type StationKind = 'deck' | 'helm' | 'shield' | 'cannon' | 'wrench'
export type SubAnimal = 'turtle' | 'seahorse' | 'dolphin' | 'octopus' | 'whale'
export type HazardKind = 'rock' | 'jelly' | 'urchin'
export type SubStage = 'ready' | 'play' | 'won' | 'lost'

export interface SubPlayer {
  active: boolean
  hearts: number
  safe: boolean
  keys: string
  turn: number
  x: number
  y: number
  station: StationKind
}

export interface SubCage {
  x: number
  y: number
  hp: number
  maxHp: number
}

export interface SubPearl {
  x: number
  y: number
  collected: boolean
}

export interface SubHazard {
  x: number
  y: number
  vx: number
  vy: number
  hp: number
  maxHp: number
  radius: number
  kind: HazardKind
  phase: number
}

export interface SubBolt {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  color: string
}

export interface SubBurst {
  x: number
  y: number
  tick: number
  color: string
  kind: 'pop' | 'shield' | 'heal' | 'cage'
}

export interface SubLeak {
  x: number
  y: number
}

export interface SubLevelSpec {
  readonly name: string
  readonly animal: SubAnimal
  readonly start: { readonly x: number; readonly y: number }
  readonly rescue: { readonly x: number; readonly y: number }
  readonly cages: ReadonlyArray<{ readonly x: number; readonly y: number }>
  readonly pearls: ReadonlyArray<{ readonly x: number; readonly y: number }>
  readonly hazards: ReadonlyArray<{
    readonly x: number
    readonly y: number
    readonly vx: number
    readonly vy: number
    readonly kind: HazardKind
  }>
}

export const stations = {
  helm: { x: 25, y: 0 },
  shield: { x: 0, y: -15 },
  cannon: { x: 0, y: 15 },
  wrench: { x: -25, y: 0 },
} as const

const firstLevel: SubLevelSpec = {
  name: 'Coral Reef',
  animal: 'turtle',
  start: { x: 110, y: 240 },
  rescue: { x: 760, y: 220 },
  cages: [
    { x: 320, y: 140 },
    { x: 470, y: 340 },
    { x: 610, y: 165 },
  ],
  pearls: [
    { x: 230, y: 190 },
    { x: 380, y: 250 },
    { x: 520, y: 130 },
    { x: 560, y: 350 },
    { x: 680, y: 280 },
  ],
  hazards: [
    { x: 350, y: 270, vx: -0.45, vy: 0.35, kind: 'rock' },
    { x: 490, y: 190, vx: 0.3, vy: -0.35, kind: 'jelly' },
    { x: 630, y: 310, vx: -0.35, vy: -0.3, kind: 'rock' },
    { x: 700, y: 160, vx: -0.3, vy: 0.4, kind: 'jelly' },
  ],
}

export const subLevels: ReadonlyArray<SubLevelSpec> = [
  firstLevel,
  {
    name: 'Kelp Forest',
    animal: 'seahorse',
    start: { x: 110, y: 260 },
    rescue: { x: 760, y: 160 },
    cages: [
      { x: 290, y: 130 },
      { x: 410, y: 360 },
      { x: 550, y: 220 },
      { x: 660, y: 340 },
    ],
    pearls: [
      { x: 210, y: 200 },
      { x: 330, y: 290 },
      { x: 460, y: 140 },
      { x: 520, y: 360 },
      { x: 640, y: 150 },
      { x: 710, y: 270 },
    ],
    hazards: [
      { x: 330, y: 210, vx: -0.5, vy: 0.4, kind: 'rock' },
      { x: 450, y: 280, vx: 0.35, vy: -0.4, kind: 'jelly' },
      { x: 540, y: 135, vx: 0.6, vy: 0.25, kind: 'urchin' },
      { x: 620, y: 310, vx: -0.4, vy: -0.35, kind: 'jelly' },
      { x: 700, y: 230, vx: -0.5, vy: 0.3, kind: 'rock' },
    ],
  },
  {
    name: 'Sunken Lagoon',
    animal: 'dolphin',
    start: { x: 110, y: 220 },
    rescue: { x: 760, y: 310 },
    cages: [
      { x: 290, y: 350 },
      { x: 420, y: 130 },
      { x: 560, y: 350 },
      { x: 670, y: 155 },
    ],
    pearls: [
      { x: 220, y: 150 },
      { x: 340, y: 230 },
      { x: 460, y: 320 },
      { x: 510, y: 170 },
      { x: 630, y: 260 },
      { x: 720, y: 180 },
    ],
    hazards: [
      { x: 310, y: 250, vx: 0.5, vy: 0.4, kind: 'rock' },
      { x: 430, y: 220, vx: -0.4, vy: 0.45, kind: 'jelly' },
      { x: 510, y: 340, vx: 0.65, vy: -0.25, kind: 'urchin' },
      { x: 590, y: 150, vx: -0.45, vy: 0.4, kind: 'rock' },
      { x: 660, y: 280, vx: -0.35, vy: -0.45, kind: 'jelly' },
      { x: 720, y: 220, vx: -0.6, vy: 0.3, kind: 'urchin' },
    ],
  },
  {
    name: 'Jellyfish Grotto',
    animal: 'octopus',
    start: { x: 110, y: 240 },
    rescue: { x: 765, y: 240 },
    cages: [
      { x: 280, y: 125 },
      { x: 340, y: 365 },
      { x: 490, y: 220 },
      { x: 610, y: 130 },
      { x: 640, y: 360 },
    ],
    pearls: [
      { x: 210, y: 240 },
      { x: 310, y: 220 },
      { x: 410, y: 140 },
      { x: 430, y: 340 },
      { x: 550, y: 170 },
      { x: 570, y: 320 },
      { x: 700, y: 240 },
    ],
    hazards: [
      { x: 300, y: 260, vx: 0.45, vy: -0.45, kind: 'jelly' },
      { x: 390, y: 190, vx: -0.55, vy: 0.35, kind: 'rock' },
      { x: 460, y: 330, vx: 0.7, vy: -0.25, kind: 'urchin' },
      { x: 530, y: 150, vx: -0.4, vy: 0.5, kind: 'jelly' },
      { x: 600, y: 270, vx: -0.5, vy: -0.4, kind: 'rock' },
      { x: 670, y: 190, vx: 0.4, vy: 0.45, kind: 'jelly' },
      { x: 710, y: 330, vx: -0.65, vy: -0.3, kind: 'urchin' },
    ],
  },
  {
    name: 'Starlight Abyss',
    animal: 'whale',
    start: { x: 110, y: 240 },
    rescue: { x: 770, y: 230 },
    cages: [
      { x: 275, y: 140 },
      { x: 310, y: 360 },
      { x: 470, y: 120 },
      { x: 510, y: 365 },
      { x: 660, y: 240 },
    ],
    pearls: [
      { x: 205, y: 185 },
      { x: 240, y: 305 },
      { x: 380, y: 230 },
      { x: 440, y: 190 },
      { x: 480, y: 290 },
      { x: 580, y: 145 },
      { x: 590, y: 340 },
      { x: 715, y: 165 },
    ],
    hazards: [
      { x: 295, y: 240, vx: 0.55, vy: 0.4, kind: 'rock' },
      { x: 375, y: 155, vx: 0.45, vy: 0.45, kind: 'jelly' },
      { x: 410, y: 335, vx: 0.75, vy: -0.3, kind: 'urchin' },
      { x: 490, y: 240, vx: -0.45, vy: 0.5, kind: 'jelly' },
      { x: 565, y: 180, vx: -0.6, vy: 0.4, kind: 'rock' },
      { x: 605, y: 310, vx: -0.7, vy: -0.3, kind: 'urchin' },
      { x: 690, y: 150, vx: -0.45, vy: 0.5, kind: 'jelly' },
      { x: 720, y: 320, vx: -0.7, vy: -0.35, kind: 'urchin' },
    ],
  },
]

const leakSpots: ReadonlyArray<SubLeak> = [
  { x: -16, y: -12 },
  { x: 14, y: -11 },
  { x: -14, y: 12 },
  { x: 16, y: 11 },
  { x: -28, y: -6 },
]

const burstDuration = 14
const boltSpeed = 4.4
const boltLife = 50
const playerWalkSpeed = 1.2
const maxSubSpeed = 2.6
const turboMultiplier = 1.65

const hazardRadius: Record<HazardKind, number> = {
  rock: 14,
  jelly: 13,
  urchin: 12,
}

const hazardScore: Record<HazardKind, number> = {
  rock: 50,
  jelly: 75,
  urchin: 100,
}

function keyVector(keys: string) {
  let dx = 0
  let dy = 0
  if (Str.includes('l')(keys)) {
    dx -= 1
  }
  if (Str.includes('r')(keys)) {
    dx += 1
  }
  if (Str.includes('u')(keys)) {
    dy -= 1
  }
  if (Str.includes('d')(keys)) {
    dy += 1
  }
  if (dx !== 0 && dy !== 0) {
    const inv = 1 / Math.SQRT2
    dx *= inv
    dy *= inv
  }
  return { dx, dy }
}

function wrapAngle(angle: number): number {
  let a = angle
  while (a > Math.PI) {
    a -= Math.PI * 2
  }
  while (a < -Math.PI) {
    a += Math.PI * 2
  }
  return a
}

function rotateToward(current: number, target: number, step: number): number {
  const diff = wrapAngle(target - current)
  if (Math.abs(diff) <= step) {
    return target
  }
  return wrapAngle(current + Math.sign(diff) * step)
}

function clampToCabin(x: number, y: number) {
  const rx = 31
  const ry = 19
  const norm = (x * x) / (rx * rx) + (y * y) / (ry * ry)
  if (norm <= 1) {
    return { x, y }
  }
  const scale = 1 / Math.sqrt(norm)
  return { x: x * scale, y: y * scale }
}

function nearestStation(x: number, y: number): Option.Option<Exclude<StationKind, 'deck'>> {
  const candidates: ReadonlyArray<readonly [Exclude<StationKind, 'deck'>, { readonly x: number; readonly y: number }]> =
    [
      ['helm', stations.helm],
      ['shield', stations.shield],
      ['cannon', stations.cannon],
      ['wrench', stations.wrench],
    ]
  let best: Option.Option<Exclude<StationKind, 'deck'>> = Option.none()
  let bestDist = stationRadius * stationRadius
  for (const [kind, pos] of candidates) {
    const dx = x - pos.x
    const dy = y - pos.y
    const d2 = dx * dx + dy * dy
    if (d2 <= bestDist) {
      bestDist = d2
      best = Option.some(kind)
    }
  }
  return best
}

function createPlayer(id: number, active: boolean, hearts: number): SubPlayer {
  const angle = (id * 2.1) % (Math.PI * 2)
  const radius = id === 0 ? 0 : 8
  return {
    active,
    hearts,
    safe: false,
    keys: '',
    turn: 0,
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    station: 'deck',
  }
}

function createHazard(spec: SubLevelSpec['hazards'][number], index: number): SubHazard {
  const hp = spec.kind === 'rock' ? 3 : 2
  const radius = hazardRadius[spec.kind]
  return {
    x: spec.x,
    y: spec.y,
    vx: spec.vx,
    vy: spec.vy,
    hp,
    maxHp: hp,
    radius,
    kind: spec.kind,
    phase: index * 1.3,
  }
}

export class Submarine {
  players = M.empty<number, SubPlayer>()
  levelIndex = 0
  level: SubLevelSpec = firstLevel
  score = 0
  rescued = 0
  ticks = 0
  hull = 6
  maxHull = 6
  stage: SubStage = 'ready'

  subX = 110
  subY = 240
  prevSubX = 110
  prevSubY = 240
  subVx = 0
  subVy = 0
  facing: 1 | -1 = 1

  shieldAngle = 0
  shieldActive = false
  shieldFlashTicks = 0
  cannonAngle = 0
  cannonActive = false
  cannonCooldown = 0
  wrenchActive = false
  repairProgress = 0
  turboTicks = 0
  invulnTicks = 0

  cages: Array<SubCage> = []
  pearls: Array<SubPearl> = []
  hazards: Array<SubHazard> = []
  bolts: Array<SubBolt> = []
  bursts: Array<SubBurst> = []
  leaks: Array<SubLeak> = []

  private startingScore = 0
  private disconnected = M.empty<string, { x: number; y: number; station: StationKind }>()

  constructor() {
    this.join(0)
    this.resetLevel()
  }

  get cagesRemaining(): number {
    return this.cages.length
  }

  get rescueUnlocked(): boolean {
    return this.cages.length === 0
  }

  get shieldHalfArc(): number {
    return this.shieldActive ? 1.05 : 0.65
  }

  goalText(): string {
    if (this.stage === 'ready') {
      return 'Move to a station & hold Action to dive!'
    }
    if (this.stage === 'won') {
      return 'Rescued the ' + this.level.animal + '!'
    }
    if (this.stage === 'lost') {
      return 'Hull breached! Repair at the wrench & try again'
    }
    if (this.cages.length > 0) {
      const noun = this.cages.length === 1 ? 'crystal cage' : 'crystal cages'
      return 'Crack ' + this.cages.length + ' ' + noun + ' · ' + this.hull + '/' + this.maxHull + ' hull'
    }
    return 'Swim to the ' + this.level.animal + '! · ' + this.hull + '/' + this.maxHull + ' hull'
  }

  join(id: number, active = true): void {
    if (!M.has(this.players, id)) {
      M.set(this.players, id, createPlayer(id, active, this.displayHearts()))
    }
  }

  joinController(id: number, controller: string): void {
    const saved = Option.getOrUndefined(M.get(this.disconnected, controller))
    M.remove(this.disconnected, controller)
    const base = createPlayer(id, true, this.displayHearts())
    if (saved !== undefined) {
      base.x = saved.x
      base.y = saved.y
      base.station = saved.station
    }
    base.safe = this.stage === 'won'
    M.set(this.players, id, base)
  }

  leaveController(id: number, controller: string): void {
    const player = Option.getOrUndefined(M.get(this.players, id))
    if (player !== undefined) {
      M.set(this.disconnected, controller, {
        x: player.x,
        y: player.y,
        station: player.station,
      })
      M.remove(this.players, id)
    }
  }

  input(id: number, keys: string): void {
    this.join(id)
    const p = Option.getOrUndefined(M.get(this.players, id))
    if (p !== undefined) {
      p.active ||= keys !== ''
      p.keys = keys
    }
    if (keys !== '' && this.stage === 'ready') {
      this.stage = 'play'
    }
  }

  nextLevel(): void {
    const nextSpec = subLevels[this.levelIndex + 1]
    if ((this.stage !== 'won' && this.stage !== 'lost') || nextSpec === undefined) {
      return
    }
    this.levelIndex++
    this.level = nextSpec
    if (this.stage === 'won') {
      this.startingScore = this.score
    }
    this.resetLevel()
  }

  retryLevel(): void {
    if (this.stage === 'lost') {
      this.resetLevel()
    }
  }

  resetCampaign(): void {
    this.levelIndex = 0
    this.level = firstLevel
    this.startingScore = 0
    this.rescued = 0
    this.resetLevel()
  }

  private displayHearts(): number {
    if (this.hull <= 0) {
      return 0
    }
    return Math.min(3, Math.ceil((this.hull / this.maxHull) * 3))
  }

  private syncPlayerHearts(): void {
    const hearts = this.displayHearts()
    const safe = this.stage === 'won'
    for (const p of M.values(this.players)) {
      p.hearts = hearts
      p.safe = safe
    }
  }

  private resetLevel(): void {
    M.clear(this.disconnected)
    this.ticks = 0
    this.hull = this.maxHull
    this.stage = 'ready'
    this.score = this.startingScore
    this.subX = this.level.start.x
    this.subY = this.level.start.y
    this.prevSubX = this.subX
    this.prevSubY = this.subY
    this.subVx = 0
    this.subVy = 0
    this.facing = 1
    this.shieldAngle = 0
    this.shieldActive = false
    this.shieldFlashTicks = 0
    this.cannonAngle = 0
    this.cannonActive = false
    this.cannonCooldown = 0
    this.wrenchActive = false
    this.repairProgress = 0
    this.turboTicks = 0
    this.invulnTicks = 0
    this.cages = Arr.map(this.level.cages, (c) => ({ x: c.x, y: c.y, hp: 2, maxHp: 2 }))
    this.pearls = Arr.map(this.level.pearls, (p) => ({ x: p.x, y: p.y, collected: false }))
    this.hazards = Arr.map(this.level.hazards, (h, i) => createHazard(h, i))
    this.bolts = []
    this.bursts = []
    this.leaks = []
    for (const [id, p] of this.players) {
      Object.assign(p, createPlayer(id, p.active, this.displayHearts()))
    }
  }

  private autoAimAngle(): Option.Option<number> {
    let bestDist = 230 * 230
    let bestAngle: Option.Option<number> = Option.none()
    for (const cage of this.cages) {
      const dx = cage.x - this.subX
      const dy = cage.y - this.subY
      const d2 = dx * dx + dy * dy
      if (d2 < bestDist) {
        bestDist = d2
        bestAngle = Option.some(Math.atan2(dy, dx))
      }
    }
    for (const h of this.hazards) {
      const dx = h.x - this.subX
      const dy = h.y - this.subY
      const d2 = dx * dx + dy * dy
      if (d2 < bestDist) {
        bestDist = d2
        bestAngle = Option.some(Math.atan2(dy, dx))
      }
    }
    return bestAngle
  }

  private addLeak(): void {
    const spot = leakSpots[this.leaks.length % leakSpots.length]
    if (spot !== undefined && this.leaks.length < this.maxHull - 1) {
      this.leaks.push({ x: spot.x, y: spot.y })
    }
  }

  tick(): void {
    if (this.stage !== 'play') {
      return
    }
    this.ticks++
    this.prevSubX = this.subX
    this.prevSubY = this.subY
    this.invulnTicks = Math.max(0, this.invulnTicks - 1)
    this.shieldFlashTicks = Math.max(0, this.shieldFlashTicks - 1)
    this.cannonCooldown = Math.max(0, this.cannonCooldown - 1)
    this.turboTicks = Math.max(0, this.turboTicks - 1)
    this.bursts = Arr.filter(this.bursts, (b) => this.ticks - b.tick < burstDuration)

    let helmDx = 0
    let helmDy = 0
    let shieldDx = 0
    let shieldDy = 0
    let cannonDx = 0
    let cannonDy = 0
    let shieldCrew = 0
    let cannonCrew = 0
    let wrenchCrew = 0

    for (const p of M.values(this.players)) {
      if (!p.active) {
        continue
      }
      const { dx, dy } = keyVector(p.keys)
      const holdingAction = Str.includes('b')(p.keys)
      const nearby = holdingAction ? nearestStation(p.x, p.y) : Option.none()

      if (Option.isSome(nearby)) {
        const station = nearby.value
        p.station = station
        const target = stations[station]
        p.x += (target.x - p.x) * 0.25
        p.y += (target.y - p.y) * 0.25
        if (dx !== 0 || dy !== 0) {
          p.turn = Math.atan2(dy, dx)
        }
        if (station === 'helm') {
          helmDx += dx
          helmDy += dy
        } else if (station === 'shield') {
          shieldCrew++
          shieldDx += dx
          shieldDy += dy
        } else if (station === 'cannon') {
          cannonCrew++
          cannonDx += dx
          cannonDy += dy
        } else {
          wrenchCrew++
        }
      } else {
        p.station = 'deck'
        if (dx !== 0 || dy !== 0) {
          const clamped = clampToCabin(p.x + dx * playerWalkSpeed, p.y + dy * playerWalkSpeed)
          p.x = clamped.x
          p.y = clamped.y
          p.turn = Math.atan2(dy, dx)
        }
      }
    }

    this.shieldActive = shieldCrew > 0
    this.cannonActive = cannonCrew > 0
    this.wrenchActive = wrenchCrew > 0

    // 1. Wrench: patch leaks & charge turbo boost
    if (wrenchCrew > 0) {
      this.turboTicks = Math.min(150, this.turboTicks + 3 * wrenchCrew)
      if (this.hull < this.maxHull) {
        this.repairProgress += 1.6 * wrenchCrew
        if (this.repairProgress >= 100) {
          this.repairProgress = 0
          this.hull = Math.min(this.maxHull, this.hull + 1)
          if (this.leaks.length > 0) {
            this.leaks.pop()
          }
          this.score += 50
          this.bursts.push({
            x: this.subX,
            y: this.subY,
            tick: this.ticks,
            color: '#7cff9b',
            kind: 'heal',
          })
          this.syncPlayerHearts()
        }
      }
    } else {
      this.repairProgress = Math.max(0, this.repairProgress - 0.35)
    }

    // 2. Helm: steer the submarine
    const speedBoost = this.turboTicks > 0 ? turboMultiplier : 1
    if (helmDx !== 0 || helmDy !== 0) {
      const mag = Math.hypot(helmDx, helmDy)
      const accel = 0.28 * speedBoost
      this.subVx += (helmDx / mag) * accel
      this.subVy += (helmDy / mag) * accel
      if (Math.abs(helmDx) > 0.1) {
        this.facing = helmDx > 0 ? 1 : -1
      }
    }
    this.subVx *= 0.91
    this.subVy *= 0.91
    const maxSpeed = maxSubSpeed * speedBoost
    const speed = Math.hypot(this.subVx, this.subVy)
    if (speed > maxSpeed) {
      this.subVx = (this.subVx / speed) * maxSpeed
      this.subVy = (this.subVy / speed) * maxSpeed
    }
    const minX = subRadiusX + 10
    const maxX = worldWidth - subRadiusX - 10
    const minY = subRadiusY + 22
    const maxY = worldHeight - subRadiusY - 10
    this.subX = Math.max(minX, Math.min(maxX, this.subX + this.subVx))
    this.subY = Math.max(minY, Math.min(maxY, this.subY + this.subVy))

    // 3. Shield: rotate energy arc
    if (shieldCrew > 0 && (shieldDx !== 0 || shieldDy !== 0)) {
      const targetAngle = Math.atan2(shieldDy, shieldDx)
      this.shieldAngle = rotateToward(this.shieldAngle, targetAngle, 0.18)
    }

    // 4. Bubble Cannon: aim & auto-fire sonar bolts
    if (cannonCrew > 0) {
      if (cannonDx !== 0 || cannonDy !== 0) {
        const targetAngle = Math.atan2(cannonDy, cannonDx)
        this.cannonAngle = rotateToward(this.cannonAngle, targetAngle, 0.18)
      } else {
        const autoTarget = this.autoAimAngle()
        if (Option.isSome(autoTarget)) {
          this.cannonAngle = rotateToward(this.cannonAngle, autoTarget.value, 0.14)
        }
      }
      if (this.cannonCooldown === 0) {
        const cos = Math.cos(this.cannonAngle)
        const sin = Math.sin(this.cannonAngle)
        this.bolts.push({
          x: this.subX + cos * (subRadiusX - 2),
          y: this.subY + sin * (subRadiusY + 4),
          vx: cos * boltSpeed,
          vy: sin * boltSpeed,
          life: boltLife,
          color: this.turboTicks > 0 ? '#ffe055' : '#6cf5ff',
        })
        this.cannonCooldown = cannonCrew > 1 ? 7 : 10
      }
    }

    // 5. Update bubble bolts and test hits against cages & hazards
    const survivingBolts: Array<SubBolt> = []
    for (const bolt of this.bolts) {
      bolt.x += bolt.vx
      bolt.y += bolt.vy
      bolt.life--
      if (bolt.life <= 0 || bolt.x < 0 || bolt.x > worldWidth || bolt.y < 0 || bolt.y > worldHeight) {
        continue
      }
      let hit = false
      for (const cage of this.cages) {
        if (Math.hypot(bolt.x - cage.x, bolt.y - cage.y) <= 18) {
          cage.hp--
          hit = true
          this.bursts.push({
            x: cage.x,
            y: cage.y,
            tick: this.ticks,
            color: cage.hp <= 0 ? '#ffe975' : '#85f7ff',
            kind: 'cage',
          })
          break
        }
      }
      if (!hit) {
        for (const h of this.hazards) {
          if (Math.hypot(bolt.x - h.x, bolt.y - h.y) <= h.radius + 6) {
            h.hp--
            hit = true
            this.bursts.push({
              x: h.x,
              y: h.y,
              tick: this.ticks,
              color: '#ff9ce6',
              kind: 'pop',
            })
            break
          }
        }
      }
      if (!hit) {
        survivingBolts.push(bolt)
      }
    }
    this.bolts = survivingBolts

    // Remove cracked cages and award points
    const prevCageCount = this.cages.length
    this.cages = Arr.filter(this.cages, (c) => {
      if (c.hp > 0) {
        return true
      }
      this.score += 100
      return false
    })
    if (prevCageCount > 0 && this.cages.length === 0) {
      this.bursts.push({
        x: this.level.rescue.x,
        y: this.level.rescue.y,
        tick: this.ticks,
        color: '#ffe975',
        kind: 'cage',
      })
    }

    // Turbo-ramming a crystal cage cracks it too
    if (this.turboTicks > 0) {
      this.cages = Arr.filter(this.cages, (c) => {
        const dx = (c.x - this.subX) / (subRadiusX + 14)
        const dy = (c.y - this.subY) / (subRadiusY + 14)
        if (dx * dx + dy * dy <= 1) {
          this.score += 100
          this.bursts.push({
            x: c.x,
            y: c.y,
            tick: this.ticks,
            color: '#ffe975',
            kind: 'cage',
          })
          return false
        }
        return true
      })
    }

    // Remove popped hazards and award points
    this.hazards = Arr.filter(this.hazards, (h) => {
      if (h.hp > 0) {
        return true
      }
      this.score += hazardScore[h.kind]
      return false
    })

    // 6. Collect floating pearls
    for (const pearl of this.pearls) {
      if (pearl.collected) {
        continue
      }
      const dx = (pearl.x - this.subX) / (subRadiusX + 10)
      const dy = (pearl.y - this.subY) / (subRadiusY + 10)
      if (dx * dx + dy * dy <= 1) {
        pearl.collected = true
        this.score += 50
        this.bursts.push({
          x: pearl.x,
          y: pearl.y,
          tick: this.ticks,
          color: '#fff6b0',
          kind: 'pop',
        })
      }
    }

    // 7. Move hazards and resolve shield / hull collisions
    for (const h of this.hazards) {
      if (h.kind === 'jelly') {
        const dist = Math.hypot(this.subX - h.x, this.subY - h.y)
        if (dist < 175 && dist > 1) {
          h.vx += ((this.subX - h.x) / dist) * 0.025
          h.vy += ((this.subY - h.y) / dist) * 0.025
          const jSpeed = Math.hypot(h.vx, h.vy)
          if (jSpeed > 0.85) {
            h.vx = (h.vx / jSpeed) * 0.85
            h.vy = (h.vy / jSpeed) * 0.85
          }
        }
        h.y += Math.sin(this.ticks * 0.08 + h.phase) * 0.25
      }
      h.x += h.vx
      h.y += h.vy
      if (h.x < h.radius + 8 || h.x > worldWidth - h.radius - 8) {
        h.vx *= -1
        h.x = Math.max(h.radius + 8, Math.min(worldWidth - h.radius - 8, h.x))
      }
      if (h.y < h.radius + 20 || h.y > worldHeight - h.radius - 8) {
        h.vy *= -1
        h.y = Math.max(h.radius + 20, Math.min(worldHeight - h.radius - 8, h.y))
      }

      const dx = h.x - this.subX
      const dy = h.y - this.subY
      const normX = dx / (subRadiusX + h.radius)
      const normY = dy / (subRadiusY + h.radius)
      if (normX * normX + normY * normY <= 1) {
        const impactAngle = Math.atan2(dy, dx)
        const angleDiff = Math.abs(wrapAngle(impactAngle - this.shieldAngle))
        const pushX = Math.cos(impactAngle)
        const pushY = Math.sin(impactAngle)
        if (angleDiff <= this.shieldHalfArc) {
          // Blocked by the energy shield!
          h.vx = pushX * 2.2
          h.vy = pushY * 2.2
          h.x = this.subX + pushX * (subRadiusX + h.radius + 6)
          h.y = this.subY + pushY * (subRadiusY + h.radius + 6)
          h.hp--
          this.shieldFlashTicks = 12
          this.score += 25
          this.bursts.push({
            x: this.subX + pushX * subRadiusX,
            y: this.subY + pushY * subRadiusY,
            tick: this.ticks,
            color: '#5cf4ff',
            kind: 'shield',
          })
        } else if (this.invulnTicks === 0) {
          // Hull hit!
          this.hull = Math.max(0, this.hull - 1)
          this.invulnTicks = 75
          this.addLeak()
          this.syncPlayerHearts()
          h.vx = pushX * 1.8
          h.vy = pushY * 1.8
          h.x = this.subX + pushX * (subRadiusX + h.radius + 4)
          h.y = this.subY + pushY * (subRadiusY + h.radius + 4)
          this.bursts.push({
            x: this.subX + pushX * (subRadiusX - 4),
            y: this.subY + pushY * (subRadiusY - 4),
            tick: this.ticks,
            color: '#ff6470',
            kind: 'pop',
          })
        }
      }
    }

    // Clean up any hazards destroyed by shield bounce
    this.hazards = Arr.filter(this.hazards, (h) => {
      if (h.hp > 0) {
        return true
      }
      this.score += hazardScore[h.kind]
      return false
    })

    if (this.hull <= 0) {
      this.stage = 'lost'
      this.syncPlayerHearts()
      return
    }

    // 8. Check rescue completion once all crystal cages are cracked
    if (this.cages.length === 0) {
      const rx = (this.level.rescue.x - this.subX) / (subRadiusX + 18)
      const ry = (this.level.rescue.y - this.subY) / (subRadiusY + 18)
      if (rx * rx + ry * ry <= 1) {
        this.score += 500
        this.rescued++
        this.stage = 'won'
        this.syncPlayerHearts()
      }
    }
  }
}
