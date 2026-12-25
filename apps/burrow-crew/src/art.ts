import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import * as R from 'effect/Record'

import { colors, heartAt, width, burstSteps, rockKind } from './game'
import type { Mine } from './game'
import { animals, bolt, swift } from './sprites'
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
const hunter = [
  ' #        # ',
  ' #c######c# ',
  ' #cccccccc# ',
  '#c##cccc##c#',
  '#cww#cc#wwc#',
  '#cw#wccw#wc#',
  '#cccccccccc#',
  '#caawwwwaac#',
  ' #awaaaawa# ',
  '  ## ## ##  ',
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
// Sky, distant ridge, foliage and three layers of soil in campaign order.
const copper = ['#63cffe', '#409d92', '#80cf45', '#c67242', '#ac4940', '#703555'] as const
const landscapes = [
  copper,
  ['#ffbd70', '#b56253', '#ffdf56', '#c68b34', '#b06347', '#893a54'],
  ['#57e2dc', '#3497c5', '#61ebaf', '#429bb6', '#39689c', '#414479'],
  ['#98e2e0', '#4c9997', '#bce855', '#799849', '#587546', '#3f5a57'],
  ['#ff806b', '#c84b4b', '#ffb33b', '#ca5940', '#a43249', '#682642'],
  ['#424591', '#5771ae', '#96adfa', '#7170ac', '#525897', '#40386d'],
  ['#ffd980', '#d68254', '#ffa453', '#cf9236', '#a96b27', '#80433b'],
  ['#ffa8b1', '#7f7cc6', '#fc847a', '#c96a87', '#974373', '#5e3c73'],
  ['#c0ebff', '#6d9fc8', '#f1fcff', '#77a9cf', '#526fa5', '#484e7d'],
  ['#2c245b', '#57548f', '#b87dfd', '#8e5fa4', '#724890', '#503472'],
] as const
const terrain = document.createElement('canvas')
terrain.width = 304
terrain.height = 240
let paintedLevel = -1
function paintTerrain(index: number) {
  const [sky, ridge, leaves, top, middle, deep] = landscapes[index] ?? copper
  const background = terrain.getContext('2d')
  if (background !== null) {
    const box = (x: number, y: number, w: number, h: number, color: string) => {
      background.fillStyle = color
      background.fillRect(x, y, w, h)
    }
    box(0, 0, 304, 48, sky)
    if (index === 5 || index === 9) {
      for (let x = 3; x < 304; x += 11) {
        box(x, (x * 7) % 17, 1, 1, '#fffef1')
      }
      box(187, 3, 12, 12, '#ffeab3')
      box(191, 1, 10, 11, sky)
    } else {
      for (const x of [20, 111, 218, 260]) {
        const y = 4 + (x % 9)
        box(x, y, 24, 4, '#fff9da')
        box(x + 5, y - 3, 13, 4, '#fff9da')
      }
      box(185, 6, 13, 13, '#fff397')
      box(183, 8, 17, 9, '#fff397')
    }
    for (let x = 0; x < 310; x++) {
      const y = Math.floor(28 + 5 * Math.sin(x / 17) + 3 * Math.cos(x / 7))
      box(x, y, 1, 16, ridge)
      box(x, Math.floor(35 + 4 * Math.sin(x / 10)), 1, 12, '#267562')
    }
    for (const x of [5, 30, 46, 82, 232, 264, 282]) {
      const y = 14 + (x % 10)
      box(x + 6, y + 8, 4, 18, '#683951')
      for (let i = 0; i < 4; i++) {
        box(x + 4 - i * 2, y + i * 4, 8 + i * 4, 6, '#155950')
        box(x + 4 - i * 2, y + i * 4, 6 + i * 2, 4, leaves)
      }
    }
    box(0, 43, 304, 5, '#489541')
    box(0, 43, 304, 2, leaves)
    box(127, 8, 50, 14, ink)
    background.fillStyle = '#acff72'
    background.font = 'bold 9px monospace'
    background.textAlign = 'center'
    background.fillText('SAFE ZONE', 152, 18)
    for (let i = width; i < width * 13; i++) {
      const x = (i % width) * 16,
        y = 32 + Math.floor(i / width) * 16
      const kind = rockKind(i)
      const soil = y < 96 ? top : y < 160 ? middle : deep
      const dark = '#190f3045'
      const light = '#fff6cd48'
      box(x, y, 16, 16, soil)
      if (kind === 'dirt') {
        for (let k = 0; k < 8; k++) {
          const seed = Math.floor(65_000 * Math.abs(Math.sin(i * 32 + k)))
          box(x + (seed % 14), y + (Math.floor(seed / 17) % 15), 2, 1, k % 3 === 0 ? light : dark)
        }
      } else if (kind === 'clay') {
        box(x, y + 3, 16, 2, dark)
        box(x, y + 10, 16, 2, dark)
        box(x + 2, y + 6, 11, 1, light)
        box(x + 4, y + 13, 9, 1, light)
      } else if (kind === 'bedrock') {
        box(x, y, 16, 2, dark)
        box(x, y, 2, 16, dark)
        box(x + 3, y + 4, 5, 2, dark)
        box(x + 7, y + 6, 2, 5, dark)
        box(x + 9, y + 10, 5, 2, dark)
        box(x + 2, y + 2, 4, 1, light)
        box(x + 10, y + 6, 4, 1, light)
      } else {
        // Dense granite boulder pocket.
        box(x + 1, y + 2, 14, 12, '#3d4054')
        box(x + 2, y + 1, 12, 14, '#5e627a')
        box(x + 3, y + 3, 9, 8, '#7d829c')
        box(x + 4, y + 3, 5, 2, '#bcc1d9')
        box(x + 9, y + 9, 4, 4, '#3d4054')
        box(x + 5, y + 7, 3, 2, '#4a4e66')
      }
    }
  }
}
export function draw({
  c,
  m,
  progress,
  colorFor = (id) => colors[id] ?? 'white',
}: {
  c: CanvasRenderingContext2D
  m: Mine
  progress: number
  colorFor?: (id: number) => string
}): void {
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
        o: '#db5c27',
        b: '#4966ac',
      })
    )
    let y = 48 + Math.floor(at / width) * 16 - rows.length - 1
    for (const row of rows) {
      let x = (at % width) * 16 + (16 - row.length) / 2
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
  if (paintedLevel !== m.levelIndex) {
    paintTerrain(m.levelIndex)
    paintedLevel = m.levelIndex
  }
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
  if (m.heartVisible) {
    sprite(
      heartAt,
      [
        '  ###  ###  ',
        ' #ccc##ccc# ',
        '#cwwccccccc#',
        '#cwcccccccc#',
        '#cccccccccc#',
        ' #cccccccc# ',
        '  #cccccc#  ',
        '   #cccc#   ',
        '    #cc#    ',
        '     ##     ',
      ],
      '#ff4265'
    )
  }
  if (m.powerAvailable && S.has(m.tunnels, m.level.powerAt)) {
    sprite(m.level.powerAt, bolt, '#ffe050')
  }
  const powered = m.powerTicks > 0
  for (const hose of m.hoses) {
    const x = (hose.start % width) * 16 + 8
    const y = Math.floor(hose.start / width) * 16 + 40
    const dx = (hose.end % width) * 16 + 8 - x
    const dy = Math.floor(hose.end / width) * 16 + 40 - y
    box(x - 1, y - 1, dx === 0 ? 3 : dx, dy === 0 ? 3 : dy, powered ? '#00ceea' : '#e47939')
    box(x, y, dx === 0 ? 1 : dx, dy === 0 ? 1 : dy, powered ? '#ffffff' : '#fff692')
  }
  for (const s of m.slimes) {
    const t = Math.min(1, (m.ticks - s.moved + progress) / s.patrolSteps)
    const inflation =
      Math.max(0, s.pressure - (s.pumps > 0 ? s.pumps : -1) * (1 - progress) * (s.pressure === 0 ? 0 : 1)) / s.capacity
    motion(s.at, s.from, t, 1 + inflation * 0.95)
    if (s.kind === 'hunter') {
      sprite(s.at, hunter, '#ff942e')
    } else if (s.kind === 'swift') {
      sprite(s.at, swift, '#6aff98')
    } else {
      sprite(s.at, slime, s.kind === 'tough' ? '#b792ff' : '#ff5469')
    }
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
  for (const [id, p] of m.players) {
    if (p.hearts === 0 || p.safe || (!p.active && m.stage === 'rescue')) {
      continue
    }
    const t = Math.min(1, (m.ticks - p.moved + progress) / p.stepSteps)
    if (p.at >= width && !S.has(m.tunnels, p.at)) {
      const tx = (p.at % width) * 16
      const ty = 32 + Math.floor(p.at / width) * 16
      const carved = Math.max(2, Math.round(16 * t))
      if (p.at === p.from + 1) {
        box(tx, ty, carved, 16, ink)
      } else if (p.at === p.from - 1) {
        box(tx + 16 - carved, ty, carved, 16, ink)
      } else if (p.at === p.from + width) {
        box(tx, ty, 16, carved, ink)
      } else {
        box(tx, ty + 16 - carved, 16, carved, ink)
      }
      // Flying rock chips while carving through solid rock.
      const chip = (m.ticks + id * 3) % 4
      box(tx + 3 + ((chip * 5) % 10), ty + 3 + ((chip * 3) % 10), 2, 2, '#fff5da')
      box(tx + 11 - ((chip * 3) % 9), ty + 11 - ((chip * 5) % 9), 2, 2, '#ffcf44')
    }
    c.globalAlpha = p.shield > 0 && m.ticks % 12 < 6 ? 0.5 : 1
    motion(p.at, p.from, t, 1)
    if (powered || p.at < width) {
      c.strokeStyle = powered ? '#7fffff' : '#bcff85'
      c.beginPath()
      c.arc((p.at % width) * 16 + 8, Math.floor(p.at / width) * 16 + 40, 9, 0, Math.PI * 2)
      c.stroke()
    }
    sprite(p.at, miner, colorFor(id))
    c.restore()
    c.globalAlpha = 1
  }
  if (m.stage === 'rescue' || m.stage === 'won') {
    const at = m.level.rescueAt
    sprite(at, animals[m.level.animal], '#9dc8ff')
    if (m.stage === 'won') {
      const x = (at % width) * 16 + 8
      const y = Math.floor(at / width) * 16 + 23
      box(x - 3, y, 2, 1, '#ff657a')
      box(x + 1, y, 2, 1, '#ff657a')
      box(x - 4, y + 1, 8, 2, '#ff657a')
      box(x - 3, y + 3, 6, 1, '#ff657a')
      box(x - 2, y + 4, 4, 1, '#ff657a')
      box(x - 1, y + 5, 2, 1, '#ff657a')
    }
  }
}
