import * as Arr from 'effect/Array'
export const actions = [
  'Wave',
  'Chop',
  'Mine',
  'Pick',
  'Fish',
  'Build',
  'Pet',
  'Open',
  'Roast',
  'Read',
  'Plant',
  'Water',
  'Dig',
  'Dock',
  'Cook',
  'Craft',
  'Cabin',
  'Fence',
  'Lamp',
  'Flowers',
  'Pack',
  'Reel',
  'Feed',
  'Dive',
  'Sail',
  'Light',
  'Ring',
  'Forge',
  'Cut',
  'Unearth',
] as const
export type Action = (typeof actions)[number]
export type Point = { x: number; y: number }
export type Site = Point & { action: Action }
export const plots = ['Cabin', 'Lamp', 'Fence', 'Flowers'] as const
export const bells = [
  { x: -12, y: -7 },
  { x: -4, y: -11 },
  { x: 4, y: -6 },
]
export const pets = [
  { x: -12, y: 8 },
  { x: 30, y: -6 },
  { x: 28, y: 22 },
]
export const reefs = [
  { x: -11, y: 23 },
  { x: 7, y: 25 },
  { x: 32, y: 24 },
]
export const crystals = [
  { x: 19, y: -9 },
  { x: 34, y: 3 },
  { x: 25, y: 10 },
]
export const shells = [
  { x: 3, y: 12 },
  { x: 8, y: 12 },
  { x: 14, y: 12 },
  { x: -13, y: 11 },
  { x: 23, y: 13 },
  { x: 33, y: 11 },
]
export function noise([x, y]: [number, number]) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43_758.5453
  return n - Math.floor(n)
}
export function land([x, y]: [number, number]) {
  if (y >= 19) {
    return (
      ((x + 10) / 7) ** 2 + ((y - 23) / 4) ** 2 <= 1 ||
      ((x - 6) / 6) ** 2 + ((y - 24) / 4) ** 2 <= 1 ||
      ((x - 29) / 8) ** 2 + ((y - 23) / 5) ** 2 <= 1
    )
  }
  if (x === 11 || x < -16 || x > 36) {
    return false
  }
  if (
    y < -12 + Math.round(1.5 * Math.sin(x * 0.55) + ((x - 10) / 16) ** 2) ||
    y > 14 + Math.round(Math.sin(x * 0.54) + Math.cos(x * 0.31))
  ) {
    return false
  }
  return ((x + 7) / 4) ** 2 + ((y - 2) / 3) ** 2 > 1 && ((x - 25) / 4) ** 2 + ((y - 4) / 3) ** 2 > 1
}
export function beach([x, y]: [number, number]) {
  return y >= 19 || (y >= 10 && !land([x, y + 3]))
}
export const sites: Array<Site> = []
function place(action: Action, points: ReadonlyArray<Point>) {
  for (const p of points) {
    sites.push({ ...p, action })
  }
}
place('Plant', [
  { x: 7, y: 6 },
  { x: -9, y: 8 },
  { x: 20, y: 1 },
])
place('Dock', [{ x: 6, y: 13 }])
place('Roast', [{ x: 5, y: 7 }])
place('Read', [{ x: 3, y: 6 }])
place('Build', [{ x: 10, y: 7 }])
place('Pet', [{ x: 18, y: 5 }])
place('Open', [{ x: 32, y: -2 }])
place('Forge', [{ x: 1, y: 3 }])
place('Sail', [{ x: 6, y: 14 }])
place('Light', [{ x: 34, y: 9 }])
place('Ring', bells)
place('Feed', pets)
place('Dive', reefs)
place('Cut', crystals)
place('Pick', shells)
place('Chop', [
  { x: 2, y: 8 },
  { x: 0, y: 5 },
  { x: 4, y: 2 },
  { x: 8, y: 2 },
  { x: 9, y: 3 },
  { x: -2, y: 9 },
  { x: 15, y: 8 },
])
place('Mine', [
  { x: 5, y: 10 },
  { x: 8, y: 4 },
  { x: -1, y: 11 },
  { x: 0, y: 1 },
  { x: 15, y: 2 },
])
for (let y = -12; y <= 26; y++) {
  for (let x = -16; x <= 36; x++) {
    if (!land([x, y]) || beach([x, y]) || (x >= 0 && x <= 10 && y >= 1 && y <= 11) || noise([x, y]) > 0.185) {
      continue
    }
    let clear = true
    for (const site of sites) {
      if (Math.abs(site.x - x) + Math.abs(site.y - y) < 2) {
        clear = false
        break
      }
    }
    if (clear) {
      sites.push({ x, y, action: noise([y, x + 4]) < 0.24 ? 'Mine' : 'Chop' })
    }
  }
}

// Each hunt hides one star in each part of the archipelago. A saved round
// always restores the same locations, including the ones already unearthed.
export const regions = ['Willow Lake', 'Moon Peaks', 'Pine Camp', 'Amber Woods', 'Pearl Keys']
export function region(p: Point) {
  if (p.y >= 18) {
    return 4
  }
  if (p.x > 11) {
    return 3
  }
  if (p.y < 0) {
    return 1
  }
  return p.x < 0 ? 0 : 2
}
const hidingPlaces: Array<Array<Point>> = [[], [], [], [], []]
for (let y = -13; y <= 28; y++) {
  for (let x = -16; x <= 36; x++) {
    if (!land([x, y])) {
      continue
    }
    let empty = true
    for (const site of sites) {
      if (site.x === x && site.y === y) {
        empty = false
        break
      }
    }
    if (empty) {
      hidingPlaces[region({ x, y })]?.push({ x, y })
    }
  }
}
export function starSpots(round: number) {
  return Arr.map(
    hidingPlaces,
    (choices, i) => choices[Math.floor(noise([round + 1, i + 3]) * choices.length)] ?? { x: 4, y: 8 }
  )
}
