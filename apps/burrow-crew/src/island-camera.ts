import * as Arr from 'effect/Array'

import type { Point } from './island-world'

type Target = Point & { id: number }
function bounds(group: ReadonlyArray<Target>) {
  const xs = Arr.map(group, (p) => p.x)
  const ys = Arr.map(group, (p) => p.y)
  const dx = Math.max(...xs) - Math.min(...xs),
    dy = Math.max(...ys) - Math.min(...ys)
  return { dx, dy, x: Math.min(...xs) + dx / 2, y: Math.min(...ys) + dy / 2 }
}
// Divide on the widest axis. Siblings share a camera until they outgrow it.
export function cameras(players: ReadonlyArray<Target>) {
  const groups = [players.length > 0 ? players : [{ id: -1, x: 5, y: 7 }]]
  for (let i = 0; i < groups.length && groups.length < 4; i++) {
    const group = groups[i]
    if (group === undefined) {
      continue
    }
    const { dx, dy, x, y } = bounds(group)
    if (dx <= 14 && dy <= 11) {
      continue
    }
    const b = Arr.filter(group, (p) => (dx >= dy ? p.x < x : p.y < y))
    const a = Arr.filter(group, (p) => (dx >= dy ? p.x >= x : p.y >= y))
    groups[i] = b
    groups.push(a)
    i--
  }
  return Arr.map(groups, (group, i) => {
    const { dx, dy, x, y } = bounds(group)
    const w = groups.length === 1 ? 304 : 152,
      h = groups.length <= 2 ? 240 : 120
    const zoom = Math.min(1, w / ((dx + 5) * 16), h / ((dy + 5) * 16))
    return { group, x: x * 16 + 8, y: y * 16 + 6, left: (i % 2) * w, top: Math.floor(i / 2) * h, w, h, zoom }
  })
}
