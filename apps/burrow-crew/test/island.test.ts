import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import { expect, it } from 'vitest'

import { Island } from '../src/island'
import { cameras } from '../src/island-camera'

function moveTo(game: Island, id: number, x: number, y: number) {
  game.join(id)
  const p = Option.getOrThrow(M.get(game.players, id))
  Object.assign(p, { x, y })
  return p
}
function act(game: Island, id = 0) {
  game.input(id, 'b')
  game.tick()
  game.input(id, '')
}
it('lets different campers gather for a shared crossing and find the puppy before the treasure', () => {
  const g = new Island()
  const p = moveTo(g, 0, 10, 7)
  g.input(0, 'r')
  g.tick()
  expect(p.x).toBe(10)
  moveTo(g, 0, 2, 8)
  act(g)
  act(g)
  expect(g.wood).toBe(2)
  expect(new Island(g.save()).restingAt({ x: 2, y: 8 })).toBe(true)
  moveTo(g, 0, 4, 2)
  act(g)
  moveTo(g, 0, 8, 2)
  act(g)
  moveTo(g, 1, 8, 4)
  act(g, 1)
  moveTo(g, 1, 5, 10)
  act(g, 1)
  moveTo(g, 1, 10, 7)
  act(g, 1)
  expect(g).toMatchObject({ bridge: true, wood: 0, stone: 1 })
  moveTo(g, 0, 10, 7)
  g.input(0, 'r')
  g.tick()
  expect(p.x).toBe(11)
  const next = new Island(g.save())
  moveTo(next, 0, 32, -2)
  expect(next.action(0)).not.toBe('Open')
  moveTo(next, 1, 18, 5)
  act(next, 1)
  expect(next.action(0)).toBe('Open')
  act(next)
  expect(new Island(next.save())).toMatchObject({ bridge: true, puppy: true, treasure: true })
})
it('shares garden harvests, dock catches and campfire meals', () => {
  const g = new Island()
  g.wood = 4
  g.stone = 2
  moveTo(g, 0, 6, 13)
  act(g)
  act(g)
  expect(g.action(0)).toBe('Reel')
  for (let i = 0; i < 65; i++) {
    g.tick()
  }
  act(g)
  expect(g.fish).toBe(2)
  moveTo(g, 1, 7, 6)
  act(g, 1)
  expect(g.action(1)).toBe('Water')
  for (let i = 0; i < 5; i++) {
    act(g, 1)
  }
  expect(g.action(1)).toBe('Dig')
  act(g, 1)
  moveTo(g, 0, 5, 7)
  expect(g.action(0)).toBe('Cook')
  act(g)
  expect(new Island(g.save())).toMatchObject({ meals: 1, fish: 1, carrots: 2, dock: true })
})
it('keeps shells collected and lets the crew close the scrapbook', () => {
  const g = new Island()
  moveTo(g, 0, 3, 12)
  act(g)
  act(g)
  expect(new Island(g.save()).shells).toBe(1)
  moveTo(g, 0, 3, 6)
  act(g)
  expect(g.journal).toBe(true)
  act(g)
  expect(g.journal).toBe(false)
})

it('lets a camper place and pack a cabin without interrupting a friend', () => {
  const g = new Island()
  g.wood = 4
  g.stone = 2
  act(g)
  g.input(0, 'u')
  g.input(1, 'r')
  g.tick()
  expect(g.action(0)).toBe('Cabin')
  expect(Option.getOrThrow(M.get(g.players, 1)).x).toBe(6)
  act(g)
  expect(g.wood).toBe(0)
  const loaded = new Island(g.save())
  loaded.join(0)
  expect(loaded.action(0)).toBe('Pack')
  act(loaded)
  expect(loaded.wood).toBe(4)
  expect(loaded.stone).toBe(2)
})
it('splits for distant groups, reunites them, and frames every player even at capacity', () => {
  const crew = Array.from({ length: 12 }, (_, id) => ({ id, x: (id % 4) * 15 - 14, y: Math.floor(id / 4) * 16 - 9 }))
  const views = cameras(crew)
  expect(views).toHaveLength(4)
  let count = 0
  for (const view of views) {
    for (const p of view.group) {
      count++
      expect(Math.abs(p.x * 16 + 8 - view.x) * view.zoom).toBeLessThan(view.w / 2)
      expect(Math.abs(p.y * 16 + 6 - view.y) * view.zoom).toBeLessThan(view.h / 2)
    }
  }
  expect(count).toBe(12)
  for (const p of crew) {
    p.x = p.id
    p.y = 4
  }
  expect(cameras(crew)).toHaveLength(1)
})

it('lets campers find stars in any order and restores the next hunt after reload', () => {
  const g = new Island()
  g.beacon = true
  g.boat = true
  g.bridge = true
  const first = g.stars
  for (const s of first) {
    moveTo(g, 0, s.x, s.y)
    expect(g.action(0)).toBe('Unearth')
    act(g)
    expect(new Island(g.save()).found).toBe(g.found)
  }
  const loaded = new Island(g.save())
  expect(loaded.round).toBe(1)
  expect(loaded.stars).not.toEqual(first)
  expect(loaded.stars).toEqual(g.stars)
})

it('points campers to missing materials and then to the bridge', () => {
  const g = new Island()
  expect(g.intro).toBe(true)
  expect(g.goal()).toContain('0/6 logs')
  expect(g.markers()).toEqual(
    expect.arrayContaining([expect.objectContaining({ action: 'Chop' }), expect.objectContaining({ action: 'Mine' })])
  )
  g.wood = 6
  expect(g.markers()).not.toContainEqual(expect.objectContaining({ action: 'Chop' }))
  g.stone = 3
  expect(g.markers()).toEqual([{ x: 10, y: 7, action: 'Build' }])
})
it('guides Pip home before the welcome party and remembers both milestones', () => {
  const g = new Island()
  Object.assign(g, {
    bridge: true,
    puppy: true,
    treasure: true,
    pickaxe: true,
    dock: true,
    boat: true,
    gems: 7,
    pearls: 7,
    song: 2,
  })
  moveTo(g, 0, 34, 9)
  act(g)
  expect(g.beacon).toBe(false)
  expect(g.markers()).toEqual([{ x: 4, y: -6, action: 'Ring' }])
  moveTo(g, 1, 4, -6)
  act(g, 1)
  expect(g.goal()).toContain('guide Pip home')
  act(g)
  expect(g.beacon).toBe(true)
  const home = new Island(g.save())
  expect(home.mission()).toBe('Welcome party')
  expect(home.goal()).toContain('invite friends')
  home.friends = 7
  home.carrots = 1
  expect(home.goal()).toContain('Fish at the dock')
  home.fish = 1
  moveTo(home, 0, 5, 7)
  act(home)
  expect(new Island(home.save()).party()).toBe(true)
})
