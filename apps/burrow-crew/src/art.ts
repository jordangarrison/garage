import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import * as R from 'effect/Record'

import { colors, panda, width, walkSteps, patrolSteps, burstSteps } from './game'
import type { Mine } from './game'
const ink = '#211933'
const miner = [
  '    ####    ',
  '  ##cccc##  ',
  ' #cccwwccc# ',
  ' #ccwyywcc# ',
  '#ccccwwcccc#',
  '############',
  ' #ssssssss# ',
  ' #sw#ss#ws# ',
  '  #ssssss#  ',
  ' #ccbbbbcc# ',
  '#sscyyyycSS#',
  ' ##bbbbbb## ',
  '  #bb##bb#  ',
  ' ##aa##aa## ',
]
const slime = [
  '   #    #   ',
  '  #c####c#  ',
  ' #cccccccc# ',
  '#cwwccccccc#',
  '#cc#cccc#cc#',
  '#ccw#cc#wcc#',
  '#cccccccccc#',
  '#cca#ww#acc#',
  ' #aaaaaaaa# ',
  '  ## ## ##  ',
]
const bear = [
  ' ##      ## ',
  '####    ####',
  '##wwwwwwww##',
  '#wwwwwwwwww#',
  '#w###ww###w#',
  '#w#w#ww#w#w#',
  '#wwww##wwww#',
  ' #wsswwssw# ',
  '  ########  ',
  ' ##wwwwww## ',
  ' ##wwwwww## ',
  '  ###  ###  ',
]
const terrain = document.createElement('canvas')
terrain.width = 304
terrain.height = 240
const background = terrain.getContext('2d')
if (background !== null) {
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    background.fillStyle = color
    background.fillRect(x, y, w, h)
  }
  box(0, 0, 304, 32, '#63cffe')
  for (const x of [20, 111, 218, 260]) {
    const y = 4 + (x % 9)
    box(x, y, 24, 4, '#fff9da')
    box(x + 5, y - 3, 13, 4, '#fff9da')
  }
  box(185, 6, 13, 13, '#fff397')
  box(183, 8, 17, 9, '#fff397')
  for (let x = 0; x < 310; x++) {
    const y = Math.floor(16 + 5 * Math.sin(x / 17) + 3 * Math.cos(x / 7))
    box(x, y, 1, 16, '#409d92')
    box(x, Math.floor(23 + 4 * Math.sin(x / 10)), 1, 12, '#267562')
  }
  for (const x of [5, 30, 46, 82, 232, 264, 282]) {
    const y = 4 + (x % 10)
    box(x + 6, y + 8, 4, 18, '#683951')
    for (let i = 0; i < 4; i++) {
      box(x + 4 - i * 2, y + i * 4, 8 + i * 4, 6, '#155950')
      box(x + 4 - i * 2, y + i * 4, 6 + i * 2, 4, '#80cf45')
    }
  }
  box(0, 27, 304, 5, '#489541')
  box(0, 27, 304, 2, '#b4ec56')
  for (let i = 0; i < 247; i++) {
    const x = (i % width) * 16,
      y = 32 + Math.floor(i / width) * 16
    const [soil, dark, light] =
      y < 96
        ? ['#c67242', '#a65336', '#eb9854']
        : y < 160
          ? ['#ac4940', '#853740', '#d9694c']
          : ['#703555', '#532845', '#964360']
    box(x, y, 16, 16, soil)
    for (let k = 0; k < 9; k++) {
      const seed = Math.floor(65_000 * Math.abs(Math.sin(i * 32 + k)))
      box(x + (seed % 14), y + (Math.floor(seed / 17) % 15), 1 + (seed % 3), 1 + (k % 2), k % 3 === 0 ? light : dark)
    }
    if (i % 17 === 4 || i % 23 === 2) {
      box(x + 4, y + 7, 8, 5, dark)
      box(x + 6, y + 5, 5, 3, dark)
      box(x + 6, y + 5, 3, 1, light)
    }
  }
}
export function draw({ c, m, progress }: { c: CanvasRenderingContext2D; m: Mine; progress: number }): void {
  function box(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  function sprite(at: number, rows: Array<string>, color: string) {
    const palette = M.fromIterable<string, string>(
      R.toEntries({
        '#': ink,
        c: color,
        w: '#fffbe4',
        y: '#ffc037',
        s: '#ffa977',
        S: '#ffa977',
        a: '#a93158',
        b: '#4966ac',
      })
    )
    let y = 48 + Math.floor(at / width) * 16 - rows.length - 1
    for (const row of rows) {
      let x = (at % width) * 16 + 2
      for (const pixel of row) {
        if (pixel !== ' ') {
          box(x, y, 1, 1, Option.getOrUndefined(M.get(palette, pixel)) ?? ink)
        }
        x++
      }
      y++
    }
  }
  c.imageSmoothingEnabled = false
  c.drawImage(terrain, 0, 0)
  for (const at of m.tunnels) {
    const x = (at % width) * 16,
      y = 32 + Math.floor(at / width) * 16
    box(x, y, 16, 16, ink)
    if (!S.has(m.tunnels, at - width)) {
      box(x, y, 16, 2, '#130f27')
    }
    if (!S.has(m.tunnels, at + width)) {
      box(x, y + 14, 16, 2, '#493047')
    }
  }
  for (const at of m.gems) {
    sprite(
      at,
      [
        '    ####    ',
        '   #wwcc#   ',
        '  #wwcccc#  ',
        '   #cccc#   ',
        '    #cc#    ',
        '     ##     ',
        '            ',
        '            ',
      ],
      '#5cf4ed'
    )
  }
  function motion(at: number, from: number, t: number, scale: number) {
    const x = (at % width) * 16 + 8
    const y = Math.floor(at / width) * 16 + 40
    c.save()
    c.translate(
      x + ((from % width) - (at % width)) * 16 * (1 - t),
      y + (Math.floor(from / width) - Math.floor(at / width)) * 16 * (1 - t)
    )
    c.scale(scale, scale)
    c.translate(-x, -y)
  }
  for (const hose of m.hoses) {
    const x = (hose.start % width) * 16 + 8
    const y = Math.floor(hose.start / width) * 16 + 40
    const dx = (hose.end % width) * 16 + 8 - x
    const dy = Math.floor(hose.end / width) * 16 + 40 - y
    box(x - 1, y - 1, dx === 0 ? 3 : dx, dy === 0 ? 3 : dy, '#e47939')
    box(x, y, dx === 0 ? 1 : dx, dy === 0 ? 1 : dy, '#fff692')
  }
  for (const s of m.slimes) {
    const t = Math.min(1, (m.ticks - s.moved + progress) / patrolSteps)
    const inflation =
      Math.max(0, s.pressure - (s.pumps > 0 ? s.pumps : -1) * (1 - progress) * (s.pressure === 0 ? 0 : 1)) / s.capacity
    motion(s.at, s.from, t, 1 + inflation * 0.95)
    sprite(s.at, slime, s.kind === 'tough' ? '#b792ff' : '#ff5469')
    c.restore()
  }
  for (const { at, tick } of m.pops) {
    const burst = (m.ticks - tick + progress) / burstSteps
    for (let i = 0; i < 10; i++) {
      const radius = 7 + burst * 13
      box(
        (at % width) * 16 + 8 + Math.cos((i * Math.PI) / 5) * radius,
        Math.floor(at / width) * 16 + 40 + Math.sin((i * Math.PI) / 5) * radius,
        3 - burst * 2,
        3 - burst * 2,
        '#fff38a'
      )
    }
  }
  if (m.stage === 'rescue' || m.stage === 'won') {
    sprite(panda, bear, 'white')
  }
  for (const [id, p] of m.players) {
    c.globalAlpha = p.shield > 0 && m.ticks % 12 < 6 ? 0.5 : 1
    motion(p.at, p.from, Math.min(1, (m.ticks - p.moved + progress) / walkSteps), 1)
    sprite(p.at, miner, colors[id] ?? 'white')
    c.restore()
    c.globalAlpha = 1
  }
}
