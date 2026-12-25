import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { bells, crystals, land, pets, plots, reefs, shells, sites, regions, starSpots } from './island-world'
import type { Action, Point, Site } from './island-world'
export { actions } from './island-world'
export type { Action } from './island-world'

function bitAt(points: ReadonlyArray<Point>, p: Point) {
  return 1 << Arr.findFirstIndex(points, (q) => q.x === p.x && q.y === p.y).pipe(Option.getOrElse(() => 0))
}
function tile(p: Point) {
  return (p.y + 20) * 100 + p.x + 30
}
function camper(id: number) {
  const x = 4 + (id % 6),
    y = 8 + Math.floor(id / 6)
  return {
    x,
    y,
    fromX: x,
    fromY: y,
    moved: -10,
    keys: '',
    active: true,
    safe: false,
    hearts: 1,
    cooldown: 0,
    message: '',
    activity: 'Wave' as Action,
    casting: 0,
    choosing: false,
    plan: -1,
    busy: false,
    tap: false,
  }
}
type Objective = { hint: string; target: Action; alternate?: Action }
type Camper = ReturnType<typeof camper>
export class Island {
  players = M.empty<number, Camper>()
  ticks = 0
  garden = 0
  carrots = 0
  meals = 0
  dock = false
  wood = 0
  stone = 0
  shells = 0
  fish = 0
  treats = 0
  bridge = false
  puppy = false
  puppyFoundAt = -100
  treasure = false
  journal = false
  revision = 0
  private picked = 0
  boat = false
  pickaxe = false
  gems = 0
  pearls = 0
  friends = 0
  song = 0
  beacon = false
  intro = true
  arrivedAt = -500
  party() {
    return this.beacon && this.friends === 7 && this.meals > 0
  }
  mission() {
    if (this.party()) {
      return 'Pip is home!'
    }
    if (this.beacon) {
      return 'Welcome party'
    }
    const done = Number(this.treasure) + Number(this.gems === 7) + Number(this.pearls === 7) + Number(this.song === 3)
    return 'Bring Pip home · ' + done + '/4'
  }
  round = 0
  found = 0
  stars = starSpots(0)
  distance(p: Point) {
    let closest = Infinity
    if (this.beacon) {
      for (const [i, spot] of this.stars.entries()) {
        if ((this.found & (1 << i)) === 0) {
          closest = Math.min(closest, Math.abs(spot.x - p.x) + Math.abs(spot.y - p.y))
        }
      }
    }
    return closest
  }
  buildings = M.empty<number, number>()
  resting = M.empty<number, number>()
  total(mask: number) {
    return Number(Boolean(mask & 1)) + Number(Boolean(mask & 2)) + Number(Boolean(mask & 4))
  }
  ready() {
    return this.gems === 7 && this.pearls === 7 && this.song === 3 && this.treasure
  }
  restingAt(site: Point) {
    return Option.getOrElse(M.get(this.resting, tile(site)), () => 0) > this.ticks
  }

  constructor(save = '') {
    const [base = '', expansion = '', buildings = '', resources = '', hunt = ''] = Str.split(save, '|')
    if (!/^([0-9]{1,6},){13}[0-9]{1,6}$/.test(base)) {
      return
    }
    const [
      wood = 0,
      stone = 0,
      fish = 0,
      treats = 0,
      bridge,
      puppy,
      treasure,
      picked = 0,
      shells = 0,
      ticks = 0,
      garden = 0,
      carrots = 0,
      meals = 0,
      dock = 0,
    ] = Arr.map(Str.split(base, ','), Number)
    this.wood = wood
    this.stone = stone
    this.fish = fish
    this.treats = treats
    this.bridge = bridge === 1
    this.puppy = puppy === 1
    this.treasure = treasure === 1
    this.picked = picked
    this.shells = shells
    this.ticks = ticks
    this.garden = garden
    this.carrots = carrots
    this.meals = meals
    this.dock = dock === 1
    if (!/^([0-9],){6}[0-9]$/.test(expansion)) {
      this.picked = 0
      return
    }
    const [boat, axe, gems = 0, pearls = 0, friends = 0, song = 0, light] = Arr.map(Str.split(expansion, ','), Number)
    this.boat = boat === 1
    this.pickaxe = axe === 1
    this.gems = gems & 7
    this.pearls = pearls & 7
    this.friends = friends & 7
    this.song = Math.min(song, 3)
    this.beacon = light === 1
    this.intro = !this.bridge
    if (/^\d{1,6}:\d{1,2}$/.test(hunt)) {
      const [round = 0, found = 0] = Arr.map(Str.split(hunt, ':'), Number)
      this.round = round
      this.found = found % 31
      this.stars = starSpots(round)
    }
    for (const entry of Str.split(buildings, ',')) {
      if (/^\d{1,4}:[0-3]$/.test(entry)) {
        const [key = 0, value = 0] = Arr.map(Str.split(entry, ':'), Number)
        M.set(this.buildings, key, value)
      }
    }
    for (const entry of Str.split(resources, ',')) {
      if (/^\d{1,4}:\d{1,4}$/.test(entry)) {
        const [key = 0, value = 0] = Arr.map(Str.split(entry, ':'), Number)
        M.set(this.resting, key, this.ticks + value)
      }
    }
  }
  save() {
    const extras = Arr.join(
      Arr.map(
        [Number(this.boat), Number(this.pickaxe), this.gems, this.pearls, this.friends, this.song, Number(this.beacon)],
        String
      ),
      ','
    )
    const plans = Arr.join(
      Arr.map([...this.buildings], ([k, v]) => k + ':' + v),
      ','
    )
    const depleted = Arr.join(
      Arr.map(
        Arr.filter([...this.resting], ([, v]) => v > this.ticks),
        ([k, v]) => k + ':' + (v - this.ticks)
      ),
      ','
    )
    return (
      Arr.join(
        Arr.map(
          [
            this.wood,
            this.stone,
            this.fish,
            this.treats,
            Number(this.bridge),
            Number(this.puppy),
            Number(this.treasure),
            this.picked,
            this.shells,
            this.ticks % 9000,
            this.garden,
            this.carrots,
            this.meals,
            Number(this.dock),
          ],
          String
        ),
        ','
      ) +
      '|' +
      extras +
      '|' +
      plans +
      '|' +
      depleted +
      '|' +
      this.round +
      ':' +
      this.found
    )
  }
  join(id: number) {
    if (!M.has(this.players, id)) {
      M.set(this.players, id, camper(id))
    }
  }
  input(id: number, keys: string) {
    this.join(id)
    const p = Option.getOrUndefined(M.get(this.players, id))
    if (p === undefined) {
      return
    }
    if (keys !== '') {
      this.intro = false
    }
    if (p.choosing && keys !== '' && keys !== 'b') {
      p.plan = /u/.test(keys) ? 0 : /r/.test(keys) ? 1 : /d/.test(keys) ? 2 : 3
    }
    if (/b/.test(keys) && !/b/.test(p.keys)) {
      p.tap = true
    }
    if (!/b/.test(keys)) {
      p.busy = false
    }
    p.keys = keys
  }
  visible(site: Site) {
    if (site.action === 'Dive') {
      return (this.pearls & bitAt(reefs, site)) === 0
    }
    if (site.action === 'Cut') {
      return (this.gems & bitAt(crystals, site)) === 0
    }
    if (site.action === 'Feed') {
      return (this.friends & bitAt(pets, site)) === 0
    }
    if (site.action === 'Ring') {
      return this.song < 3
    }
    if (site.action === 'Forge') {
      return !this.pickaxe
    }
    if (site.action === 'Sail') {
      return !this.boat
    }
    if (site.action === 'Light') {
      return !this.beacon
    }
    if (site.action === 'Chop' || site.action === 'Mine') {
      return !this.restingAt(site)
    }
    if (site.action === 'Pick') {
      return (this.picked & bitAt(shells, site)) === 0
    }
    if (site.action === 'Build') {
      return !this.bridge
    }
    if (site.action === 'Open') {
      return this.puppy && !this.treasure
    }
    if (site.action === 'Pet') {
      return !this.puppy
    }
    return true
  }
  nearby(p: Point): Site {
    if (this.distance(p) === 0) {
      return { x: p.x, y: p.y, action: 'Unearth' }
    }
    if (M.has(this.buildings, tile(p))) {
      return { ...p, action: 'Pack' }
    }
    const shore = !land([p.x, p.y + 1]) || !land([p.x, p.y - 1]) || !land([p.x + 1, p.y]) || !land([p.x - 1, p.y])
    let best: Site = { x: p.x, y: p.y, action: !land([p.x, p.y]) ? 'Fish' : shore ? 'Fish' : 'Craft' }
    let range = 2
    for (const site of sites) {
      const distance = Math.abs(site.x - p.x) + Math.abs(site.y - p.y)
      if (distance < range && this.visible(site)) {
        best = site
        range = distance
      }
    }
    if (best.action === 'Sail' && !this.dock) {
      return { ...best, action: 'Dock' }
    }
    if (best.action === 'Craft') {
      for (const site of sites) {
        if (site.x === p.x && site.y === p.y) {
          return { ...best, action: 'Wave' }
        }
      }
    }
    if (best.action === 'Plant' && this.garden > 0) {
      return { ...best, action: this.garden >= 600 ? 'Dig' : 'Water' }
    }
    if (best.action === 'Dock' && this.dock) {
      return { ...best, action: 'Fish' }
    }
    if (best.action === 'Roast' && this.carrots > 0 && this.fish > 0) {
      return { ...best, action: 'Cook' }
    }
    return best
  }
  action(id: number): Action {
    const p = Option.getOrUndefined(M.get(this.players, id))
    if (!this.journal && p?.choosing === true) {
      return plots[p.plan] ?? 'Craft'
    }
    if (!this.journal && p !== undefined && p.casting > 0) {
      return 'Reel'
    }
    return this.journal ? 'Read' : p !== undefined ? this.nearby(p).action : 'Wave'
  }
  private objective(): Objective {
    if (!this.beacon) {
      if (!this.bridge) {
        if (this.wood < 6 || this.stone < 3) {
          return this.supplies('Bridge to the puppy', 6, 3)
        }
        return { hint: 'Build the bridge → The puppy knows where the lamp is!', target: 'Build' }
      }
      if (!this.puppy) {
        return { hint: 'Find the puppy across the bridge to track down the lamp.', target: 'Pet' }
      }
      if (!this.treasure) {
        return { hint: 'Follow the puppy northeast. Open the chest for the lamp!', target: 'Open' }
      }
      if (!this.pickaxe) {
        if (this.wood < 3 || this.stone < 4) {
          return this.supplies('Pickaxe for crystals', 3, 4)
        }
        return { hint: 'Forge a pickaxe by the tent to cut the lamp crystals.', target: 'Forge' }
      }
      if (this.gems !== 7) {
        return { hint: 'Cut crystals for the lighthouse lens · ' + this.total(this.gems) + '/3', target: 'Cut' }
      }
      if (!this.dock) {
        if (this.wood < 4 || this.stone < 2) {
          return this.supplies('Dock for the pearl boat', 4, 2)
        }
        return { hint: 'Build a dock on the south beach to launch a boat.', target: 'Dock' }
      }
      if (!this.boat) {
        if (this.wood < 6 || this.shells < 3) {
          return {
            hint: 'Pearl boat · ' + Math.min(this.wood, 6) + '/6 logs · ' + Math.min(this.shells, 3) + '/3 shells',
            target: this.wood < 6 ? 'Chop' : 'Pick',
          }
        }
        return { hint: 'Tap Sail at the dock to reach the glowing pearls.', target: 'Sail' }
      }
      if (this.pearls !== 7) {
        return {
          hint: 'Sail south. Dive for pearls to power the lamp · ' + this.total(this.pearls) + '/3',
          target: 'Dive',
        }
      }
      if (this.song !== 3) {
        return { hint: 'Call Pip with the bells · Moon → Sun → Star · ' + this.song + '/3', target: 'Ring' }
      }
      return { hint: 'Pip heard you! Light the east lighthouse to guide Pip home.', target: 'Light' }
    }
    if (this.friends !== 7) {
      if (this.carrots === 0) {
        return this.grow('to invite friends')
      }
      return {
        hint: 'Feed carrots to invite friends to Pip’s party · ' + this.total(this.friends) + '/3',
        target: 'Feed',
      }
    }
    if (this.meals === 0) {
      if (this.carrots === 0) {
        return this.grow('for Pip’s dinner')
      }
      if (this.fish === 0) {
        return { hint: 'Fish at the dock for dinner. Tap Reel when you see !', target: 'Dock' }
      }
      return { hint: 'Cook at the campfire to start Pip’s welcome party!', target: 'Roast' }
    }
    return { hint: this.huntHint(), target: 'Unearth' }
  }
  private grow(reason: string) {
    const verb = this.garden === 0 ? 'Plant' : this.garden >= 600 ? 'Dig up' : 'Water'
    return { hint: verb + ' carrots ' + reason + ' at the garden.', target: 'Plant' as const }
  }
  private supplies(name: string, logs: number, rocks: number) {
    const target: Action = this.wood < logs ? 'Chop' : 'Mine'
    return {
      hint:
        name +
        ' · ' +
        Math.min(this.wood, logs) +
        '/' +
        logs +
        ' logs · ' +
        Math.min(this.stone, rocks) +
        '/' +
        rocks +
        ' rocks',
      target,
      alternate: this.stone < rocks ? ('Mine' as const) : target,
    }
  }
  markers() {
    const { target, alternate } = this.objective()
    const matches = Arr.filter(
      sites,
      (s) =>
        (s.action === target || s.action === alternate) &&
        this.visible(s) &&
        (this.bridge || s.x < 11) &&
        (target !== 'Ring' || bitAt(bells, s) === 1 << this.song)
    )
    if (target !== 'Chop' && target !== 'Mine') {
      return matches
    }
    const nearest: Array<Site> = []
    for (const action of ['Chop', 'Mine']) {
      let best = Infinity
      for (const s of matches) {
        if (s.action !== action) {
          continue
        }
        const d = Math.abs(s.x - 5) + Math.abs(s.y - 7)
        if (d < best) {
          best = d
        }
      }
      for (const s of matches) {
        if (s.action === action && Math.abs(s.x - 5) + Math.abs(s.y - 7) <= best + 1) {
          nearest.push(s)
        }
      }
    }
    return nearest
  }
  goal() {
    if (this.journal) {
      return 'Our scrapbook · Press Read to return'
    }
    return this.objective().hint
  }
  private huntHint() {
    const left = Arr.filter(regions, (_, i) => (this.found & (1 << i)) === 0)
    return (
      'Star hunt ' +
      (this.round + 1) +
      ' · ' +
      (5 - left.length) +
      '/5 · Search ' +
      (left[0] ?? 'camp') +
      ' and follow the sparks!'
    )
  }
  canWalk(x: number, y: number) {
    return (
      land([x, y]) || (this.bridge && x === 11 && y === 7) || (this.boat && y >= 12 && y <= 29 && x >= -18 && x <= 38)
    )
  }
  private craft(p: Camper) {
    p.choosing = false
    const plan = plots[p.plan]
    if (plan === undefined) {
      p.message = 'Choose a direction'
      return
    }
    if (M.has(this.buildings, tile(p))) {
      p.message = 'Already built'
      return
    }
    const logs = p.plan === 0 ? 4 : 1
    const rocks = Math.max(0, 2 - p.plan)
    if (this.wood < logs || this.stone < rocks) {
      p.message = logs + ' logs + ' + rocks + ' stone'
      return
    }
    this.wood -= logs
    this.stone -= rocks
    M.set(this.buildings, tile(p), p.plan)
    p.message = plan + '!'
  }
  private use(p: Camper) {
    const site = this.nearby(p)
    p.activity = site.action
    p.cooldown = 35
    p.busy = true
    if (p.choosing) {
      this.craft(p)
      this.revision++
      return
    }
    if (p.casting > 0) {
      if (p.casting <= 70) {
        this.fish += this.dock && site.x === 6 ? 2 : 1
        p.message = 'Caught!'
        p.activity = 'Fish'
      } else {
        p.message = 'Wait for !'
      }
      p.casting = 0
      this.revision++
      return
    }
    switch (site.action) {
      case 'Unearth':
        this.found += bitAt(this.stars, p)
        this.wood += 2
        this.stone++
        p.message = 'Star found!'
        if (this.found === 31) {
          this.found = 0
          this.round++
          this.stars = starSpots(this.round)
          p.message = 'Five stars!'
        }
        break
      case 'Reel':
      case 'Cabin':
      case 'Flowers':
      case 'Fence':
      case 'Lamp':
      case 'Craft':
        p.choosing = true
        p.plan = -1
        p.message = 'Move to pick'
        break
      case 'Pack': {
        const plan = Option.getOrElse(M.get(this.buildings, tile(p)), () => 3)
        this.wood += plan === 0 ? 4 : 1
        this.stone += Math.max(0, 2 - plan)
        M.remove(this.buildings, tile(p))
        p.message = 'Packed!'
        break
      }
      case 'Forge':
        if (this.wood >= 3 && this.stone >= 4) {
          this.wood -= 3
          this.stone -= 4
          this.pickaxe = true
          p.message = 'Pickaxe!'
        } else {
          p.message = '3 logs + 4 rocks'
        }
        break
      case 'Sail':
        if (this.wood >= 6 && this.shells >= 3) {
          this.wood -= 6
          this.shells -= 3
          this.boat = true
          p.message = 'Sail south!'
        } else {
          p.message = '6 logs + 3 shells'
        }
        break
      case 'Light':
        if (this.ready()) {
          this.beacon = true
          this.arrivedAt = this.ticks
          p.message = 'Pip is home!'
        } else {
          p.message = 'See goal below'
        }
        break
      case 'Cut':
        if (this.pickaxe) {
          this.gems += bitAt(crystals, site)
          p.message = this.gems === 7 ? 'Lens ready!' : 'Lens crystal!'
        } else {
          p.message = 'Forge pickaxe'
        }
        break
      case 'Dive':
        this.pearls += bitAt(reefs, site)
        p.message = this.pearls === 7 ? 'Lamp powered!' : 'Glow pearl!'
        break
      case 'Ring': {
        const note = bitAt(bells, site)
        if (note === 1 << this.song) {
          this.song++
          p.message = this.song === 3 ? 'Pip heard us!' : 'Ding!'
        } else {
          p.message = ['Moon first', 'Sun next', 'Star next'][this.song] ?? 'Ding!'
        }
        break
      }
      case 'Feed':
        if (this.carrots > 0) {
          this.carrots--
          this.friends += bitAt(pets, site)
          p.message = 'New pal!'
        } else {
          p.message = 'Bring a carrot'
        }
        break
      case 'Plant':
        this.garden = 1
        p.message = 'Seeds!'
        break
      case 'Water':
        this.garden = Math.min(600, this.garden + 120)
        p.message = 'Splash!'
        break
      case 'Dig':
        this.garden = 0
        this.carrots += 3
        p.message = '+3 carrots'
        break
      case 'Dock':
        if (this.wood >= 4 && this.stone >= 2) {
          this.wood -= 4
          this.stone -= 2
          this.dock = true
          p.message = 'Dock built!'
        } else {
          p.message = '4 logs + 2 rocks'
        }
        break
      case 'Cook':
        this.fish--
        this.carrots--
        this.meals++
        p.message = 'Feast!'
        break
      case 'Chop':
        M.set(this.resting, tile(site), this.ticks + 3000)
        this.wood += 2
        p.message = '+2 logs'
        break
      case 'Mine':
        M.set(this.resting, tile(site), this.ticks + 3000)
        this.stone += this.pickaxe ? 3 : 2
        p.message = this.pickaxe ? '+3 rocks' : '+2 rocks'
        break
      case 'Pick':
        this.shells++
        this.picked += bitAt(shells, site)
        p.message = '+1 shell'
        break
      case 'Fish':
        p.casting = 135
        p.message = 'Wait for !'
        break
      case 'Build':
        if (this.wood >= 6 && this.stone >= 3) {
          this.wood -= 6
          this.stone -= 3
          this.bridge = true
          p.message = 'Built!'
        } else {
          p.message = '6 logs + 3 rocks'
          p.busy = false
        }
        break
      case 'Pet':
        this.puppy = true
        this.puppyFoundAt = this.ticks
        p.message = 'Woof!'
        break
      case 'Open':
        this.treasure = true
        p.message = 'Lamp found!'
        break
      case 'Roast':
        this.treats++
        p.message = 'Yum!'
        break
      case 'Read':
        p.cooldown = 0
        this.journal = true
        break
      case 'Wave':
        p.message = 'Here!'
        break
    }
    this.revision++
  }
  tick() {
    if (!this.journal) {
      this.ticks++
      if (this.garden > 0 && this.garden < 600) {
        this.garden++
        if (this.garden === 600) {
          this.revision++
        }
      }
    }
    for (const p of M.values(this.players)) {
      p.cooldown = Math.max(0, p.cooldown - 1)
      if (this.journal) {
        if (p.tap) {
          p.tap = false
          this.journal = false
          p.busy = true
          this.revision++
        }
        continue
      }
      if (p.casting > 0) {
        p.casting--
        if (p.casting === 70) {
          p.message = '! REEL !'
          p.cooldown = 70
        }
        if (p.casting === 0) {
          p.message = 'Try again'
          p.cooldown = 35
        }
      }
      if (this.ticks - p.moved < 9) {
        continue
      }
      if (p.tap || /b/.test(p.keys)) {
        if (p.tap || (!p.busy && p.cooldown === 0)) {
          p.tap = false
          this.use(p)
        }
        continue
      }
      if (p.choosing) {
        continue
      }
      if (p.keys !== '') {
        p.casting = 0
      }
      const x = p.x + Number(p.keys === 'r') - Number(p.keys === 'l')
      const y = p.y + Number(p.keys === 'd') - Number(p.keys === 'u')
      if ((x !== p.x || y !== p.y) && this.canWalk(x, y)) {
        p.fromX = p.x
        p.fromY = p.y
        p.x = x
        p.y = y
        p.moved = this.ticks
      }
    }
  }
}
