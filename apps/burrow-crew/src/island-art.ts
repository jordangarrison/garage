import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as R from 'effect/Record'

import type { Island } from './island'
import { cameras } from './island-camera'
import { beach, land, noise, sites } from './island-world'
const ink = '#382a40'
const cream = '#fff1c1'
const pip = [
  '   ###   ',
  '  #ddd#  ',
  ' #ww#ww# ',
  ' #w#w#w# ',
  ' #wwyww# ',
  '##wwwww##',
  'd#wwwww#d',
  ' #wwwww# ',
  '  #####  ',
  '  yy yy  ',
]
const pine = [
  '     #     ',
  '    #g#    ',
  '   #ygg#   ',
  '  #yyggd#  ',
  ' #ygggdd#  ',
  '  #gggg#   ',
  ' #yygggd#  ',
  '#ygggggdd# ',
  ' #gggddd#  ',
  '#ggggdddd# ',
  ' ##ddddd#  ',
  '   #aa#    ',
  '   #aa#    ',
]
const pup = ['  ##  ##   ', ' #aa##aa#  ', ' #awwwwa#  ', ' #w#w#ww###', ' #ww#wwaaaw', '  #wwwaaaa#', '  #a####a# ']
const icons = {
  Plant: ['  g g  ', '   g   ', ' aaaaa ', '#aaaaa#'],
  Dock: ['##    ', '#y#   ', '#yy#  ', '#     ', '#     '],
  Unearth: [],
  Craft: [],
  Cabin: [],
  Fence: [],
  Lamp: [],
  Flowers: [],
  Pack: [],
  Reel: [],
  Feed: [' #  # ', '#w##w#', '#wwww#', '#w##w#', '#wppw#', ' #ww# '],
  Light: ['   #   ', '  #r#  ', ' #yyy# ', ' #www# ', ' #rrr# ', ' #www# ', ' #rrr# ', '#ww#ww#', '#######'],
  Dive: ['   w   ', '  wpw  ', '#ppppp#', ' #ppp# ', '  ###  '],
  Sail: ['   #   ', '  w#w  ', ' ww#ww ', 'www#www', '#aaaaa#', ' ##### '],
  Ring: ['  #  ', ' #y# ', '#yyy#', '#yyy#', '##y##'],
  Forge: ['ssssss', ' #ss# ', '  ss  ', ' #aa# ', '#aaaa#'],
  Cut: ['  #  ', ' #w# ', '#wcc#', '#ccd#', ' #d# ', '  #  '],
  Water: [],
  Dig: [],
  Cook: [],
  Chop: pine,
  Mine: ['  ####  ', ' #wwss# ', '#wssssd#', '#ssddsd#', ' ###### '],
  Pick: ['  ###  ', ' #wpw# ', '#wpwpw#', ' #ppp# ', '  ###  '],
  Build: ['  #    ', ' ##a   ', ' #aa#  ', '   #a# ', '    #a#'],
  Pet: pup,
  Open: [' ####### ', '#ayyyyya#', '#aaaaaaa#', '#yy###yy#', '#aaaya aa#', ' ####### '],
  Roast: ['   r   ', '  rr r ', ' rryrr ', ' ryyyr ', '#aywya#', 'aa###aa'],
  Read: ['###   ###', '#ww###ww#', '#ww#wwww#', '#ww#wwww#', '#########'],
  Fish: ['   ###   ', '# #ccw#  ', '#ccccc# #', ' #ccccc# ', '  ####  '],
  Wave: ['  # #  ', ' #y#y# ', ' #yyy# ', ' #yyy# ', '  ###  '],
}
const camper = [
  '  ####  ',
  ' #cccc# ',
  '#cccccc#',
  '#wwwwww#',
  ' #f#f#f#',
  ' #ffff# ',
  '#acccc a#',
  '#fcc ccf#',
  ' #dddd# ',
  ' #a##a# ',
]
const palette = {
  '#': ink,
  w: cream,
  g: '#389855',
  y: '#ffda54',
  d: '#22556a',
  a: '#ae593a',
  r: '#ff632e',
  p: '#ff9195',
  s: '#9babb7',
  f: '#ffbf88',
}
const pixels = M.fromIterable<string, string>(R.toEntries(palette))
export function drawIsland({
  c,
  island,
  colorFor,
  progress,
}: {
  c: CanvasRenderingContext2D
  island: Island
  colorFor: (id: number) => string
  progress: number
}) {
  const t = island.ticks + progress
  function box(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color
    c.fillRect(Math.round(x), Math.round(y), w, h)
  }
  function sprite(rows: Array<string>, x: number, y: number, size = 2, color = '#56cdff') {
    let rowY = y - rows.length * size
    for (const row of rows) {
      let col = x - Math.floor((row.length * size) / 2)
      for (const ch of row) {
        if (ch !== ' ') {
          box(col, rowY, size, size, ch === 'c' ? color : (Option.getOrUndefined(M.get(pixels, ch)) ?? ink))
        }
        col += size
      }
      rowY += size
    }
  }
  function text(label: string, x: number, y: number, size = 8, color = cream) {
    c.font = 'bold ' + size + 'px monospace'
    c.fillStyle = color
    c.textAlign = 'center'
    c.fillText(label, Math.round(x), Math.round(y))
  }
  function glow(x: number, y: number) {
    const light = c.createRadialGradient(x, y, 1, x, y, 32)
    light.addColorStop(0, '#ffb235aa')
    light.addColorStop(1, '#ffab2900')
    c.fillStyle = light
    c.fillRect(x - 32, y - 32, 64, 64)
  }
  const players = Arr.map([...island.players], ([id, p]) => {
    const f = Math.min(1, (t - p.moved) / 9)
    return { id, x: p.fromX + (p.x - p.fromX) * f, y: p.fromY + (p.y - p.fromY) * f }
  })
  const targets = island.markers()
  const views = cameras(players)
  box(0, 0, 304, 240, ink)
  for (const view of views) {
    const { left, top, w, h, zoom, group } = view
    c.save()
    c.beginPath()
    c.rect(left, top, w - 1, h - 1)
    c.clip()
    c.translate(left + w / 2, top + h / 2)
    c.scale(zoom, zoom)
    c.translate(-view.x, -view.y)
    const x0 = view.x - w / 2 / zoom,
      y0 = view.y - h / 2 / zoom
    const x1 = x0 + w / zoom,
      y1 = y0 + h / zoom
    c.imageSmoothingEnabled = false
    box(x0 - 1, y0 - 1, w / zoom + 3, h / zoom + 3, '#196ea1')
    c.drawImage(terrain(), -384, -320)
    for (let i = 0; i < 210; i++) {
      const x = ((i * 71 + t / 6) % 1088) - 352,
        y = ((i * 47) % 800) - 256
      if (!land([Math.floor(x / 16), Math.floor(y / 16)])) {
        box(x, y, 4 + (i % 5), 1, '#92edec')
      }
    }
    for (let i = 0; i < 36; i++) {
      box(179 + (i % 4) * 3, ((i * 21 + t / 4) % 500) - 240, 2, 3, '#b5fcff')
    }
    for (const y of [114, 126]) {
      box(169, y, 30, 3, ink)
    }
    for (let i = 0; i < 8; i++) {
      if (!island.bridge && i >= 2 && i <= 5) {
        continue
      }
      box(168 + i * 4, 113, 4, 16, '#804736')
      box(168 + i * 4, 113, 3, 13, '#e8a65b')
    }
    // Canvas tent with striped awning and a dark doorway.
    box(48, 88, 38, 4, '#688b40')
    for (let i = 0; i < 22; i++) {
      box(61 - i * 0.62, 67 + i, 15 + i * 1.15, 1, ink)
      if (i > 0) {
        box(62 - i * 0.62, 67 + i, 13 + i * 1.15, 1, '#ff9246')
      }
      box(62 - i * 0.58, 67 + i, 1 + i * 1.1, 1, cream)
      if (i > 7) {
        box(62 - (i - 7) * 0.42, 67 + i, (i - 7) * 0.84, 1, ink)
      }
    }
    box(62, 59, 1, 9, ink)
    box(63, 59, 9, 5, '#f95148')
    for (const site of sites) {
      if (site.x * 16 < x0 - 30 || site.x * 16 > x1 + 20 || site.y * 16 < y0 - 20 || site.y * 16 > y1 + 34) {
        continue
      }
      const x = site.x * 16 + 8,
        y = site.y * 16 + 13
      if (site.action === 'Plant') {
        box(x - 14, y - 11, 28, 13, '#774536')
        for (const offset of [-10, -3, 4]) {
          box(x + offset, y - 10, 5, 10, '#b57146')
          if (island.garden > 0) {
            box(x + offset + 1, y - 13, 2, 8, '#236342')
            box(x + offset - 1, y - 14, 6, 3, '#51a635')
            if (island.garden >= 600) {
              box(x + offset, y - 9, 4, 6, '#ff852e')
              box(x + offset + 1, y - 3, 2, 2, '#ff852e')
            }
          }
        }
        if (island.garden === 0) {
          sprite(icons.Plant, x, y - 3)
        }
        continue
      }
      if (site.action === 'Dock' && island.dock) {
        for (let j = 0; j < 7; j++) {
          box(x - 10, y - 10 + j * 4, 20, 4, ink)
          box(x - 9, y - 10 + j * 4, 18, 3, '#de914a')
        }
        continue
      }
      if (site.action === 'Light') {
        continue
      }
      if (!island.visible(site)) {
        if (island.restingAt(site)) {
          sprite(['#aa#', 'aaaa', '####'], x, y)
        }
        if (site.action === 'Feed') {
          sprite(icons.Feed, x, y + Math.sin(t / 10) * 2)
        }
        if (site.action === 'Ring') {
          sprite(icons.Ring, x, y)
        }

        if (site.action === 'Open' && island.treasure) {
          sprite([' y y y ', 'yyyyyyy', '#aaaaa#'], x, y, 2)
        }
        continue
      }
      box(x - 8, y - 2, 16, 3, '#64452e55')
      if (site.action === 'Roast') {
        glow(x, y)
      }
      if (site.action === 'Chop') {
        const autumn = site.x > 11
        const hue = autumn ? '#ed833e' : site.y < 0 ? '#389599' : '#46964a'
        box(x - 6, y - 7, 12, 7, ink)
        box(x - 4, y - 7, 7, 6, '#ae593a')
        for (let i = 0; i < 3; i++) {
          const xx = x + ([-5, 5, 0][i] ?? 0),
            yy = y - (i === 2 ? 23 : 15)
          for (let j = -8; j <= 8; j++) {
            const r = Math.round(Math.sqrt(83 - j * j))
            box(xx - r, yy + j, 2 * r, 1, ink)
            if (Math.abs(j) < 8) {
              box(xx - r + 1, yy + j, 2 * r - 2, 1, j > 4 ? '#24535a' : j < -4 ? (autumn ? '#ffd16b' : '#a1d953') : hue)
            }
          }
          box(xx - 5, yy - 3, 3, 2, autumn ? '#ffbd50' : '#84c957')
        }
        continue
      }
      if (site.action === 'Ring') {
        text(site.x === -12 ? 'Moon' : site.x === -4 ? 'Sun' : 'Star', x, y - 14)
      }
      if (site.action === 'Feed') {
        sprite(icons.Feed, x, y - Math.abs(Math.sin(t / 19)) * 4)
        continue
      }
      if (site.action === 'Sail' && !island.dock) {
        continue
      }
      sprite(
        icons[site.action],
        x,
        y + (site.action === 'Roast' ? Math.sin(t / 4) : 0),
        site.action === 'Build' ? 1 : 2
      )
    }
    if (island.puppy) {
      const run = Math.min(1, (t - island.puppyFoundAt) / 150)
      const hop = Math.abs(Math.sin(t / (run < 1 ? 4 : 13))) * 3
      sprite(pup, island.treasure ? 113 : 296 + 208 * run, (island.treasure ? 118 : 93 - 112 * run) - hop)
    }
    if (island.meals > 0) {
      for (let i = 0; i < 7; i++) {
        const y = 54 + Math.sin(i / 2) * 6
        box(37 + i * 9, y, 10, 1, ink)
        box(40 + i * 9, y, 4, 6, i % 2 === 0 ? '#ff7861' : '#ffd43e')
      }
    }
    for (const [key, plan] of island.buildings) {
      const x = ((key % 100) - 30) * 16 + 8,
        y = (Math.floor(key / 100) - 20) * 16 + 13
      if (plan === 0) {
        sprite(
          [
            '    #    ',
            '   #r#   ',
            '  #rrr#  ',
            ' #rrrrr# ',
            '#rrrrrrr#',
            ' #yaayy# ',
            ' #wwaaw# ',
            ' #wwaaw# ',
            ' ####### ',
          ],
          x,
          y,
          3
        )
      }
      if (plan === 1) {
        box(x - 1, y - 14, 3, 14, ink)
        glow(x, y - 14)
        sprite(['###', '#y#', '###'], x, y - 10)
      }
      if (plan === 2) {
        box(x - 8, y - 6, 16, 4, '#9e5535')
        box(x - 7, y - 9, 3, 9, '#de944b')
        box(x + 4, y - 9, 3, 9, '#de944b')
      }
      if (plan === 3) {
        sprite(['p y p', 'ggggg', ' ggg '], x, y)
      }
    }
    sprite(icons.Light, 552, 147, 6)
    if (!island.beacon) {
      box(543, 105, 18, 6, ink)
    }
    for (const [id, p] of island.players) {
      if (!Arr.some(group, (member) => member.id === id)) {
        continue
      }
      const f = Math.min(1, (t - p.moved) / 9)
      const x = 8 + 16 * (p.fromX + (p.x - p.fromX) * f),
        y = 13 + 16 * (p.fromY + (p.y - p.fromY) * f)
      const color = colorFor(id)
      box(x - 7, y - 2, 14, 4, '#33294166')
      sprite(camper, x, y - (f < 1 ? Math.sin(f * Math.PI) * 2 : 0), 2, color)
      if (!land([p.x, p.y]) && p.y >= 12) {
        sprite(icons.Sail, x, y + 4, 2)
      }
      box(x - 5, y - 29, 11, 9, ink)
      text(String(id + 1), x, y - 22, 8, color)
      const distance = island.distance(p)
      if (distance <= 9) {
        const count = 10 - distance
        for (let i = 0; i < count; i++) {
          const a = t / 13 + (i * 6.28) / count
          box(x + Math.cos(a) * 14, y - 10 + Math.sin(a) * 14, 2, 2, '#fffba7')
        }
      }
      if (p.choosing) {
        const cx = Math.max(x0 + 46, Math.min(x1 - 46, x))
        const cy = y < y0 + 70 / zoom ? y + 42 : y

        box(cx - 46, cy - 54, 92, 23, ink)
        text('↑ Cabin  → Lamp', cx, cy - 45, 8)
        text('← Flowers  ↓ Fence', cx, cy - 35, 8)
        text(island.action(id), x, y + 9, 8, ink)
      } else if (p.cooldown > 0) {
        const side = x > x1 - 25 ? -14 : 14
        if (p.activity === 'Fish' && p.casting === 0) {
          sprite(icons.Fish, x + side, y - 10 - Math.sin((p.cooldown / 70) * Math.PI) * 16, 1)
        } else if (p.activity === 'Roast') {
          box(x + side - 5, y - 10, 10, 2, ink)
          box(x + side - 3, y - 14, 6, 6, cream)
        } else if (p.activity === 'Wave') {
          sprite(icons.Wave, x + side, y - 14 + Math.sin(t / 3) * 3, 1)
        }
        const w = p.message.length * 5 + 6
        const cx = Math.max(x0 + w / 2, Math.min(x1 - w / 2, x)),
          cy = y < y0 + 57 / zoom ? y + 13 : y - 34
        box(cx - w / 2, cy - 9, w, 12, ink)
        text(p.message, cx, cy)
      } else if (island.action(id) !== 'Wave') {
        const a = island.action(id)
        const width = a.length * 5 + 6
        box(x - width / 2, y + 1, width, 10, ink)
        text(a, x, y + 9, 8)
      }
    }
    const dusk = Math.max(0, -Math.cos((t * Math.PI) / 4500))
    if (dusk > 0) {
      c.globalAlpha = dusk * 0.48
      box(x0 - 1, y0 - 1, w / zoom + 3, h / zoom + 3, '#241351')
      c.globalAlpha = 1
      glow(88, 116)
      for (let i = 0; i < 26; i++) {
        box(
          30 + ((i * 79) % 247) + Math.sin(t / 39 + i) * 4,
          40 + ((i * 23) % 130) + Math.sin(t / 26 + i) * 3,
          2,
          2,
          '#ffff85'
        )
      }
    }
    for (const target of targets) {
      const x = target.x * 16 + 8,
        y =
          target.y * 16 -
          (target.action === 'Chop' ? 22 : 10) -
          (target.action === 'Light' ? 44 : 0) +
          Math.sin(t / 8) * 2
      sprite(['#######', '#yyyyy#', ' #yyy# ', '  #y#  ', '   #   '], x, y, 1)
    }
    if (island.beacon) {
      const elapsed = t - island.arrivedAt
      c.beginPath()
      glow(552, 108)
      c.fillStyle = '#fff09966'
      c.moveTo(552, 108)
      c.lineTo(760, 126 + Math.sin(t / 40) * 55)
      c.lineTo(760, 186 + Math.sin(t / 40) * 55)
      c.fill()
      if (elapsed < 220) {
        const x = 608 + Math.max(0, 160 - elapsed) * 0.6
        sprite(pip, x, 163 + Math.sin(t / 7) * 2)
        sprite(['#aaaaaaa#', ' #yyyyy# ', '  #####  '], x, 167 + Math.sin(t / 7) * 2)
      } else {
        sprite(pip, 64, 143 - Math.abs(Math.sin(t / 13)) * 3)
        for (let i = 0; i < 3; i++) {
          if ((island.friends & (1 << i)) !== 0) {
            sprite(icons.Feed, 90 + i * 17, 151 - Math.abs(Math.sin(t / 8 + i)) * 4)
          }
        }
      }
    }
    if (island.party()) {
      for (let i = 0; i < 40; i++) {
        const angle = i * 2.4
        const r = (t + (i % 3) * 23) % 75
        box(88 + Math.cos(angle) * r, 80 + Math.sin(angle) * r, 3, 3, i % 2 === 1 ? cream : '#ff807a')
      }
    }
    c.restore()
    const area =
      view.y > 285
        ? 'Pearl Keys'
        : view.x > 179
          ? 'Amber Woods'
          : view.y < 0
            ? 'Moon Peaks'
            : view.x < 0
              ? 'Willow Lake'
              : 'Pine Camp'
    const ids = Arr.join(
      Arr.map(group, (p) => String(p.id + 1)),
      ','
    )
    const caption = (views.length > 1 ? ids + ' · ' : '') + area
    box(left + 3, top + 3, caption.length * 5 + 8, 12, ink)
    text(caption, left + 7 + caption.length * 2.5, top + 12, 8)
    if (views.length === 3 && left === 0 && top === 120) {
      text('Island log', 228, 137, 12)
      text('Gems ' + island.total(island.gems) + '/3   Pearls ' + island.total(island.pearls) + '/3', 228, 157, 8)
      text('Bells ' + island.song + '/3   Pals ' + island.total(island.friends) + '/3', 228, 173, 8)
    }
  }
  const mapX = views.length === 3 ? 228 : views.length > 1 ? 152 : 270,
    mapY = views.length > 1 ? 211 : 29
  box(mapX - 31, mapY - 24, 62, 48, ink)
  c.drawImage(terrain(), 64, 96, 960, 736, mapX - 30, mapY - 23, 60, 46)
  for (const site of targets) {
    const x = mapX + site.x - 10,
      y = mapY + site.y - 9
    box(x - 2, y - 2, 5, 5, ink)
    box(x - 1, y - 1, 3, 3, Math.sin(t / 10) > 0 ? '#ff5745' : '#fff4a0')
  }
  for (const p of players) {
    const x = mapX + p.x - 10,
      y = mapY + p.y - 9
    box(x - 2, y - 2, 5, 5, ink)
    box(x - 1, y - 1, 3, 3, colorFor(p.id))
  }
  if (island.intro && players.length > 0) {
    box(0, 0, 304, 240, '#16152c88')
    box(22, 34, 260, 172, ink)
    box(25, 37, 254, 166, cream)
    box(29, 41, 246, 59, '#24557d')
    box(29, 81, 246, 19, '#238dad')
    for (let i = 0; i < 21; i++) {
      box(32 + ((i * 37) % 236), 45 + ((i * 19) % 32), 1, 1, cream)
      box(31 + ((i * 43 + t / 5) % 234), 84 + ((i * 7) % 15), 6, 1, '#84e5d9')
    }
    sprite(icons.Light, 60, 88, 4)
    box(54, 60, 12, 4, ink)
    sprite(pip, 222, 88 + Math.sin(t / 10) * 2, 3)
    sprite(['#aaaaaaa#', ' #yyyyy# ', '  #####  '], 222, 95 + Math.sin(t / 10) * 2, 4)
    text('Help!', 186, 63, 11)
    text('Bring Pip home', 152, 120, 17, ink)
    text('Pip is lost at sea.', 152, 135, 10, ink)
    text('Fix the lighthouse to guide him home.', 152, 148, 10, ink)
    text('First, build a bridge to the puppy.', 152, 165, 10, ink)
    text('He can find the missing lamp!', 152, 177, 10, ink)
    text('Move to start · Follow the gold arrows', 152, 194, 9, '#914324')
  }
  if (island.beacon && t - island.arrivedAt < 220) {
    box(42, 18, 220, 32, ink)
    text('You brought Pip home!', 152, 32, 13, '#ffdf75')
    text('Meet him at the campfire', 152, 44, 9)
  }
  if (island.journal) {
    box(0, 0, 304, 240, '#221530aa')
    box(30, 27, 244, 186, ink)
    box(34, 31, 236, 178, cream)
    text('Our island scrapbook', 152, 56, 15, ink)
    const items = [
      ['Chop', island.wood + ' logs'],
      ['Mine', island.stone + ' stones'],
      ['Fish', island.fish + ' fish'],
      ['Pick', island.shells + ' shells'],
      ['Pet', island.puppy ? 'Puppy pal' : 'Find puppy'],
      ['Open', island.treasure ? 'Lamp found' : 'Find lamp'],
      ['Build', island.bridge ? 'Bridge built' : 'Fix bridge'],
      ['Roast', island.treats + ' treats'],
    ] as const
    let i = 0
    for (const [icon, label] of items) {
      const x = 66 + (i % 4) * 57,
        y = 94 + Math.floor(i / 4) * 53
      sprite(icons[icon], x, y)
      text(label, x, y + 13, 8, ink)
      i++
    }
    text(
      island.meals + ' feasts · ' + island.carrots + ' carrots · ' + (island.dock ? 'Dock built' : 'Build dock'),
      152,
      178,
      8,
      ink
    )
    text('Press action to return', 152, 196, 10, ink)
  }
}

let cached = Option.none<HTMLCanvasElement>()
function terrain() {
  if (Option.isSome(cached)) {
    return cached.value
  }
  const canvas = document.createElement('canvas')
  canvas.width = 1088
  canvas.height = 864
  const c = canvas.getContext('2d')
  if (c === null) {
    return canvas
  }
  c.translate(384, 320)
  for (const pad of [10, 6, 3, 0]) {
    for (let y = -13; y <= 28; y++) {
      for (let x = -16; x <= 36; x++) {
        if (!land([x, y])) {
          continue
        }
        const left = x * 16,
          top = y * 16
        if (pad > 0) {
          c.fillStyle = { 10: '#279fb9', 6: '#48d6cd' }[pad] ?? '#fff1c8'
          c.beginPath()
          c.roundRect(left - pad, top - pad, 16 + pad * 2, 16 + pad * 2, pad + 2)
          c.fill()
          continue
        }
        const sand = beach([x, y])
        c.fillStyle = sand ? '#ffdf92' : x > 11 ? '#d6bc57' : y < 0 ? '#79b99d' : x < 0 ? '#78be63' : '#9bd75e'
        c.fillRect(left, top, 16, 16)
        for (let j = 0; j < 10; j++) {
          const u = left + Math.floor(noise([x + j, y]) * 15),
            v = top + Math.floor(noise([y - j, x]) * 15)
          c.fillStyle = j % 2 === 1 ? '#ffffff30' : '#5e531226'
          c.fillRect(u, v, 2, 1)
          if (!sand && j === 1 && noise([x - 6, y]) > 0.63) {
            c.fillStyle = '#318555'
            c.fillRect(u, v, 1, 4)
            c.fillStyle = x % 2 === 1 ? '#ff877a' : '#fffadc'
            c.fillRect(u - 1, v, 3, 2)
          }
        }
      }
    }
  }
  for (let x = -20; x < 172; x++) {
    const y = 122 + Math.sin(x / 15) * 5
    c.fillStyle = '#e8c575'
    c.fillRect(x, y, 1, 9 + noise([x, 8]) * 3)
    if (x % 4 === 0) {
      c.fillStyle = '#c08c54'
      c.fillRect(x, y + 5, 2, 1)
    }
  }
  cached = Option.some(canvas)
  return canvas
}
