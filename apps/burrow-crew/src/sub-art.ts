import { colors } from './game'
import { stations, subRadiusX, subRadiusY, viewHeight, viewWidth, worldHeight, worldWidth } from './sub-game'
import type { HazardKind, SubAnimal, Submarine } from './sub-game'

const ink = '#1e1635'

interface ZonePalette {
  readonly top: string
  readonly mid: string
  readonly deep: string
  readonly floor: string
  readonly accent: string
  readonly ray: string
}

const coralPalette: ZonePalette = {
  top: '#24b8e3',
  mid: '#147ba8',
  deep: '#0c4870',
  floor: '#2b5e73',
  accent: '#ff7b8a',
  ray: 'rgba(180, 252, 255, 0.14)',
}

const zonePalettes: ReadonlyArray<ZonePalette> = [
  // Coral Reef
  coralPalette,
  // Kelp Forest
  {
    top: '#1ea896',
    mid: '#11706d',
    deep: '#0a3f4a',
    floor: '#1a4c4b',
    accent: '#5ce082',
    ray: 'rgba(170, 255, 220, 0.12)',
  },
  // Sunken Lagoon
  {
    top: '#32b8c4',
    mid: '#1c7c96',
    deep: '#154969',
    floor: '#6e6456',
    accent: '#ffd166',
    ray: 'rgba(255, 240, 175, 0.15)',
  },
  // Jellyfish Grotto
  {
    top: '#4c3d9e',
    mid: '#2c226d',
    deep: '#191244',
    floor: '#2a1d59',
    accent: '#d97aff',
    ray: 'rgba(200, 160, 255, 0.12)',
  },
  // Starlight Abyss
  {
    top: '#202a68',
    mid: '#121842',
    deep: '#090c26',
    floor: '#181c3e',
    accent: '#63f2ff',
    ray: 'rgba(140, 225, 255, 0.1)',
  },
]

function drawOceanBackground(
  c: CanvasRenderingContext2D,
  palette: ZonePalette,
  camX: number,
  camY: number,
  ticks: number,
  levelIndex: number
): void {
  const grad = c.createLinearGradient(0, 0, 0, viewHeight)
  grad.addColorStop(0, palette.top)
  grad.addColorStop(0.55, palette.mid)
  grad.addColorStop(1, palette.deep)
  c.fillStyle = grad
  c.fillRect(0, 0, viewWidth, viewHeight)

  // Sunbeams from the surface
  c.fillStyle = palette.ray
  for (let i = 0; i < 6; i++) {
    const baseX = ((i * 155 - camX * 0.35 + Math.sin(ticks * 0.015 + i) * 10) % (viewWidth + 120)) - 60
    c.beginPath()
    c.moveTo(baseX, 0)
    c.lineTo(baseX + 26, 0)
    c.lineTo(baseX + 74, viewHeight)
    c.lineTo(baseX + 28, viewHeight)
    c.closePath()
    c.fill()
  }

  // Starlight / bioluminescent motes
  if (levelIndex >= 3) {
    c.fillStyle = 'rgba(255, 250, 210, 0.7)'
    for (let i = 0; i < 24; i++) {
      const sx = (((i * 73 + 19 - camX * 0.2) % viewWidth) + viewWidth) % viewWidth
      const sy = (((i * 41 + 13 - camY * 0.2) % (viewHeight - 30)) + (viewHeight - 30)) % (viewHeight - 30)
      const twinkle = Math.sin(ticks * 0.08 + i) > 0.2 ? 2 : 1
      c.fillRect(Math.floor(sx), Math.floor(sy), twinkle, twinkle)
    }
  }

  // Shimmering water surface when near top of world
  const surfaceY = 14 - camY
  if (surfaceY > -20) {
    c.fillStyle = 'rgba(215, 252, 255, 0.35)'
    c.fillRect(0, Math.max(0, surfaceY - 14), viewWidth, 14)
    c.fillStyle = '#c8fbff'
    for (let x = 0; x < viewWidth; x += 8) {
      const wave = Math.sin((x + camX) * 0.08 + ticks * 0.1) * 2
      c.fillRect(x, surfaceY + wave, 8, 2)
    }
  }

  // Distant parallax coral / kelp / pillars on the seafloor
  const floorY = worldHeight - 22 - camY
  if (floorY < viewHeight + 60) {
    c.fillStyle = palette.floor
    c.fillRect(0, floorY, viewWidth, 40)
    for (let i = 0; i < 16; i++) {
      const wx = i * 62 - camX * 0.85
      if (wx < -30 || wx > viewWidth + 30) {
        continue
      }
      if (levelIndex === 1) {
        // Swaying kelp fronds
        c.strokeStyle = palette.accent
        c.lineWidth = 3
        c.beginPath()
        c.moveTo(wx, floorY + 2)
        const sway = Math.sin(ticks * 0.05 + i) * 7
        c.quadraticCurveTo(wx + sway, floorY - 22, wx - sway * 0.6, floorY - 46 - (i % 3) * 10)
        c.stroke()
      } else {
        // Coral mounds / ancient pillars
        const h = 16 + (i % 4) * 8
        c.fillStyle = i % 2 === 0 ? palette.accent : palette.floor
        c.beginPath()
        c.arc(wx, floorY, 12, Math.PI, 0)
        c.fill()
        c.fillRect(wx - 5, floorY - h, 10, h)
      }
    }
  }

  // Ambient rising bubbles
  c.strokeStyle = 'rgba(215, 252, 255, 0.4)'
  c.lineWidth = 1
  for (let i = 0; i < 14; i++) {
    const bx = (((i * 89 + 25 - camX * 0.6) % viewWidth) + viewWidth) % viewWidth
    const by = (((i * 53 - ticks * (0.45 + (i % 3) * 0.2) - camY * 0.6) % viewHeight) + viewHeight) % viewHeight
    c.beginPath()
    c.arc(bx, by, 1.5 + (i % 3), 0, Math.PI * 2)
    c.stroke()
  }
}

function drawPearl(c: CanvasRenderingContext2D, x: number, y: number, ticks: number): void {
  const bob = Math.sin(ticks * 0.1 + x * 0.05) * 2
  const py = y + bob
  c.fillStyle = 'rgba(255, 240, 175, 0.25)'
  c.beginPath()
  c.arc(x, py, 9, 0, Math.PI * 2)
  c.fill()

  c.fillStyle = ink
  c.beginPath()
  c.arc(x, py, 6, 0, Math.PI * 2)
  c.fill()

  c.fillStyle = '#ffeef8'
  c.beginPath()
  c.arc(x, py, 4.8, 0, Math.PI * 2)
  c.fill()

  c.fillStyle = '#ff9ed4'
  c.beginPath()
  c.arc(x + 1, py + 1, 2.5, 0, Math.PI * 2)
  c.fill()

  c.fillStyle = '#ffffff'
  c.fillRect(x - 2.5, py - 2.5, 2, 2)
}

function drawCage(c: CanvasRenderingContext2D, x: number, y: number, hp: number, ticks: number): void {
  const bob = Math.sin(ticks * 0.07 + x) * 2.5
  const cy = y + bob

  // Soft glow
  c.fillStyle = 'rgba(110, 245, 255, 0.22)'
  c.beginPath()
  c.arc(x, cy, 18, 0, Math.PI * 2)
  c.fill()

  // Tiny trapped golden fish inside
  c.fillStyle = '#ffcf44'
  c.beginPath()
  c.ellipse(x, cy, 5, 3.5, 0, 0, Math.PI * 2)
  c.fill()
  c.beginPath()
  c.moveTo(x - 4, cy)
  c.lineTo(x - 8, cy - 3)
  c.lineTo(x - 8, cy + 3)
  c.closePath()
  c.fill()
  c.fillStyle = ink
  c.fillRect(x + 2, cy - 1, 1.5, 1.5)

  // Crystal hexagon cage
  c.strokeStyle = ink
  c.lineWidth = 3
  c.fillStyle = hp > 1 ? 'rgba(92, 244, 255, 0.45)' : 'rgba(255, 232, 117, 0.5)'
  c.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6
    const px = x + Math.cos(a) * 13
    const py = cy + Math.sin(a) * 13
    if (i === 0) {
      c.moveTo(px, py)
    } else {
      c.lineTo(px, py)
    }
  }
  c.closePath()
  c.fill()
  c.stroke()

  c.strokeStyle = '#d4ffff'
  c.lineWidth = 1.2
  c.stroke()

  // Crack lines when damaged
  if (hp === 1) {
    c.strokeStyle = '#ffffff'
    c.lineWidth = 1.5
    c.beginPath()
    c.moveTo(x - 6, cy - 8)
    c.lineTo(x - 1, cy - 1)
    c.lineTo(x + 5, cy + 6)
    c.moveTo(x - 1, cy - 1)
    c.lineTo(x + 6, cy - 4)
    c.stroke()
  }
}

function drawHazard(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  kind: HazardKind,
  ticks: number,
  phase: number
): void {
  if (kind === 'rock') {
    c.fillStyle = ink
    c.beginPath()
    c.arc(x, y, radius + 1.5, 0, Math.PI * 2)
    c.fill()

    c.fillStyle = '#6d738d'
    c.beginPath()
    c.arc(x, y, radius, 0, Math.PI * 2)
    c.fill()

    c.fillStyle = '#9aa1bc'
    c.beginPath()
    c.arc(x - 3, y - 3, radius * 0.55, 0, Math.PI * 2)
    c.fill()

    c.fillStyle = '#474c63'
    c.beginPath()
    c.arc(x + 4, y + 4, radius * 0.35, 0, Math.PI * 2)
    c.fill()
    return
  }

  if (kind === 'jelly') {
    const pulse = Math.sin(ticks * 0.14 + phase) * 1.5
    // Tentacles
    c.strokeStyle = '#ff87db'
    c.lineWidth = 2
    for (let i = -2; i <= 2; i++) {
      const tx = x + i * 3.5
      c.beginPath()
      c.moveTo(tx, y + 2)
      c.quadraticCurveTo(tx + Math.sin(ticks * 0.15 + i + phase) * 3, y + 9, tx, y + 14)
      c.stroke()
    }
    // Bell
    c.fillStyle = ink
    c.beginPath()
    c.arc(x, y + 2, radius + 1 + pulse * 0.4, Math.PI, 0)
    c.closePath()
    c.fill()

    c.fillStyle = '#ff6ec7'
    c.beginPath()
    c.arc(x, y + 2, radius - 0.5 + pulse * 0.4, Math.PI, 0)
    c.closePath()
    c.fill()

    // Cute eyes
    c.fillStyle = '#ffffff'
    c.fillRect(x - 4.5, y - 4, 3, 3)
    c.fillRect(x + 1.5, y - 4, 3, 3)
    c.fillStyle = ink
    c.fillRect(x - 3.5, y - 3, 1.5, 1.5)
    c.fillRect(x + 2.5, y - 3, 1.5, 1.5)
    return
  }

  // Spiky purple sea urchin
  const spin = ticks * 0.04 + phase
  c.strokeStyle = '#ffe055'
  c.lineWidth = 2
  for (let i = 0; i < 8; i++) {
    const a = spin + (i * Math.PI) / 4
    c.beginPath()
    c.moveTo(x + Math.cos(a) * (radius - 2), y + Math.sin(a) * (radius - 2))
    c.lineTo(x + Math.cos(a) * (radius + 5), y + Math.sin(a) * (radius + 5))
    c.stroke()
  }
  c.fillStyle = ink
  c.beginPath()
  c.arc(x, y, radius, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#9747ff'
  c.beginPath()
  c.arc(x, y, radius - 1.5, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#ffffff'
  c.fillRect(x - 4, y - 2, 3, 3)
  c.fillRect(x + 1, y - 2, 3, 3)
  c.fillStyle = ink
  c.fillRect(x - 3, y - 1, 1.5, 1.5)
  c.fillRect(x + 2, y - 1, 1.5, 1.5)
}

function drawOceanAnimal(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  animal: SubAnimal,
  unlocked: boolean,
  won: boolean,
  ticks: number
): void {
  const bob = Math.sin(ticks * 0.09) * 3
  const ay = y + bob

  // Rescue beacon ring when unlocked
  if (unlocked) {
    const ring = 22 + Math.sin(ticks * 0.15) * 4
    c.strokeStyle = '#ffe96b'
    c.lineWidth = 2.5
    c.beginPath()
    c.arc(x, ay, ring, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = 'rgba(130, 255, 180, 0.2)'
    c.beginPath()
    c.arc(x, ay, ring - 2, 0, Math.PI * 2)
    c.fill()
  }

  // Draw the cute sea animal
  if (animal === 'turtle') {
    // Flippers
    c.fillStyle = '#5ee080'
    c.beginPath()
    c.ellipse(x - 7, ay + 6, 5, 3, 0.4, 0, Math.PI * 2)
    c.ellipse(x + 7, ay + 6, 5, 3, -0.4, 0, Math.PI * 2)
    c.fill()
    // Shell
    c.fillStyle = ink
    c.beginPath()
    c.ellipse(x, ay, 12, 9, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#2fa85e'
    c.beginPath()
    c.ellipse(x, ay, 10, 7.5, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#7bf59b'
    c.beginPath()
    c.ellipse(x, ay - 1, 6, 4.5, 0, 0, Math.PI * 2)
    c.fill()
    // Head
    c.fillStyle = '#5ee080'
    c.beginPath()
    c.arc(x + 12, ay - 2, 5, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = ink
    c.fillRect(x + 13, ay - 4, 2, 2)
  } else if (animal === 'seahorse') {
    c.fillStyle = ink
    c.beginPath()
    c.arc(x, ay - 7, 7, 0, Math.PI * 2)
    c.arc(x - 1, ay + 2, 6, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#ffae42'
    c.beginPath()
    c.arc(x, ay - 7, 5.5, 0, Math.PI * 2)
    c.arc(x - 1, ay + 2, 4.8, 0, Math.PI * 2)
    c.fill()
    // Snout & curled tail
    c.fillRect(x + 4, ay - 8, 6, 3)
    c.strokeStyle = '#ffae42'
    c.lineWidth = 3
    c.beginPath()
    c.arc(x - 2, ay + 10, 4, -Math.PI / 2, Math.PI)
    c.stroke()
    c.fillStyle = ink
    c.fillRect(x + 1, ay - 9, 2, 2)
  } else if (animal === 'dolphin') {
    c.fillStyle = ink
    c.beginPath()
    c.ellipse(x, ay, 14, 7.5, -0.1, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#5ec4ff'
    c.beginPath()
    c.ellipse(x, ay, 12.5, 6, -0.1, 0, Math.PI * 2)
    c.fill()
    // Belly & dorsal fin
    c.fillStyle = '#d6f4ff'
    c.beginPath()
    c.ellipse(x + 1, ay + 2.5, 8, 2.8, -0.1, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#5ec4ff'
    c.beginPath()
    c.moveTo(x - 2, ay - 5)
    c.lineTo(x + 2, ay - 12)
    c.lineTo(x + 5, ay - 5)
    c.closePath()
    c.fill()
    // Tail
    c.beginPath()
    c.moveTo(x - 11, ay + 1)
    c.lineTo(x - 17, ay - 4)
    c.lineTo(x - 16, ay + 5)
    c.closePath()
    c.fill()
    c.fillStyle = ink
    c.fillRect(x + 7, ay - 2, 2, 2)
  } else if (animal === 'octopus') {
    c.strokeStyle = '#ff72b6'
    c.lineWidth = 3
    for (let i = -2; i <= 2; i++) {
      c.beginPath()
      c.moveTo(x + i * 3, ay + 3)
      c.quadraticCurveTo(x + i * 5, ay + 11, x + i * 4 + Math.sin(ticks * 0.15 + i) * 2, ay + 13)
      c.stroke()
    }
    c.fillStyle = ink
    c.beginPath()
    c.arc(x, ay - 2, 10.5, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#ff72b6'
    c.beginPath()
    c.arc(x, ay - 2, 9, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#ffffff'
    c.fillRect(x - 5, ay - 3, 3.5, 3.5)
    c.fillRect(x + 1.5, ay - 3, 3.5, 3.5)
    c.fillStyle = ink
    c.fillRect(x - 4, ay - 2, 1.8, 1.8)
    c.fillRect(x + 2.5, ay - 2, 1.8, 1.8)
  } else {
    // Baby Whale
    c.fillStyle = ink
    c.beginPath()
    c.ellipse(x, ay, 15, 10, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#589bff'
    c.beginPath()
    c.ellipse(x, ay, 13.5, 8.5, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#d9f0ff'
    c.beginPath()
    c.ellipse(x + 2, ay + 4, 9, 3.5, 0, 0, Math.PI * 2)
    c.fill()
    // Tail fluke
    c.fillStyle = '#589bff'
    c.beginPath()
    c.moveTo(x - 12, ay)
    c.lineTo(x - 19, ay - 6)
    c.lineTo(x - 19, ay + 6)
    c.closePath()
    c.fill()
    // Water spout
    c.strokeStyle = '#9cf5ff'
    c.lineWidth = 1.5
    c.beginPath()
    c.moveTo(x + 3, ay - 9)
    c.lineTo(x, ay - 15)
    c.moveTo(x + 3, ay - 9)
    c.lineTo(x + 6, ay - 15)
    c.stroke()
    c.fillStyle = ink
    c.fillRect(x + 7, ay - 2, 2, 2)
  }

  // Locked bubble dome while cages remain
  if (!unlocked) {
    c.fillStyle = 'rgba(130, 225, 255, 0.28)'
    c.strokeStyle = '#9cf4ff'
    c.lineWidth = 2
    c.beginPath()
    c.arc(x, ay, 20, 0, Math.PI * 2)
    c.fill()
    c.stroke()
  }

  // Celebratory floating heart when rescued
  if (won) {
    const hx = x
    const hy = ay - 22
    c.fillStyle = '#ff5978'
    c.beginPath()
    c.arc(hx - 2.5, hy, 3, 0, Math.PI * 2)
    c.arc(hx + 2.5, hy, 3, 0, Math.PI * 2)
    c.moveTo(hx - 5.2, hy + 1)
    c.lineTo(hx, hy + 7)
    c.lineTo(hx + 5.2, hy + 1)
    c.closePath()
    c.fill()
  }
}

function drawStationIcon(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: 'helm' | 'shield' | 'cannon' | 'wrench',
  active: boolean
): void {
  // Glowing station pad
  c.fillStyle = active ? 'rgba(255, 245, 130, 0.45)' : 'rgba(255, 255, 255, 0.14)'
  c.beginPath()
  c.arc(x, y, 8.5, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = active ? '#fff480' : 'rgba(180, 230, 255, 0.45)'
  c.lineWidth = 1.2
  c.stroke()

  if (kind === 'helm') {
    // Golden ship's wheel
    c.strokeStyle = '#ffcf44'
    c.lineWidth = 1.8
    c.beginPath()
    c.arc(x, y, 4.5, 0, Math.PI * 2)
    c.stroke()
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4
      c.beginPath()
      c.moveTo(x - Math.cos(a) * 6, y - Math.sin(a) * 6)
      c.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6)
      c.stroke()
    }
    return
  }

  if (kind === 'shield') {
    // Bright cyan shield badge
    c.fillStyle = '#4ff3ff'
    c.beginPath()
    c.moveTo(x, y - 5.5)
    c.lineTo(x + 5, y - 3)
    c.lineTo(x + 4, y + 2)
    c.lineTo(x, y + 5.5)
    c.lineTo(x - 4, y + 2)
    c.lineTo(x - 5, y - 3)
    c.closePath()
    c.fill()
    c.strokeStyle = ink
    c.lineWidth = 1
    c.stroke()
    return
  }

  if (kind === 'cannon') {
    // Coral bubble cannon badge
    c.fillStyle = '#ff725e'
    c.beginPath()
    c.arc(x - 1, y + 1, 3.5, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = '#ff725e'
    c.lineWidth = 2.5
    c.beginPath()
    c.moveTo(x - 1, y + 1)
    c.lineTo(x + 5, y - 3)
    c.stroke()
    c.fillStyle = '#9cfaff'
    c.beginPath()
    c.arc(x + 6, y - 4, 2, 0, Math.PI * 2)
    c.fill()
    return
  }

  // Wrench + turbo icon
  c.strokeStyle = '#85ff75'
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(x - 4, y + 4)
  c.lineTo(x + 3, y - 3)
  c.stroke()
  c.beginPath()
  c.arc(x + 3.5, y - 3.5, 2.5, 0.5, Math.PI * 1.8)
  c.stroke()
}

function drawCrewMember(c: CanvasRenderingContext2D, x: number, y: number, suit: string, atStation: boolean): void {
  if (atStation) {
    c.strokeStyle = '#fff59c'
    c.lineWidth = 1.2
    c.beginPath()
    c.arc(x, y, 7, 0, Math.PI * 2)
    c.stroke()
  }
  // Body
  c.fillStyle = ink
  c.fillRect(x - 4, y, 8, 6)
  c.fillStyle = suit
  c.fillRect(x - 3, y + 1, 6, 4)

  // Diving helmet head
  c.fillStyle = ink
  c.beginPath()
  c.arc(x, y - 2.5, 4.5, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = suit
  c.beginPath()
  c.arc(x, y - 2.5, 3.4, 0, Math.PI * 2)
  c.fill()

  // Visor & eyes
  c.fillStyle = '#d9fcff'
  c.fillRect(x - 2.2, y - 4, 4.4, 2.4)
  c.fillStyle = ink
  c.fillRect(x - 1.5, y - 3.4, 1, 1.2)
  c.fillRect(x + 0.6, y - 3.4, 1, 1.2)
}

function drawSubmarine(
  c: CanvasRenderingContext2D,
  s: Submarine,
  sx: number,
  sy: number,
  colorFor: (id: number) => string
): void {
  const bob = Math.sin(s.ticks * 0.08) * 1.5
  const y = sy + bob
  const blink = s.invulnTicks > 0 && Math.floor(s.invulnTicks / 4) % 2 === 0

  c.save()
  c.translate(sx, y)

  // Propeller behind the sub
  const propX = -subRadiusX - 5
  const bladeH = 6 + Math.sin(s.ticks * 0.7) * 5
  if (s.turboTicks > 0) {
    // Turbo bubble stream
    for (let i = 0; i < 5; i++) {
      const bx = propX - 6 - ((s.ticks * 2 + i * 7) % 22)
      const by = Math.sin(s.ticks * 0.3 + i) * 6
      c.fillStyle = i % 2 === 0 ? '#ffe95c' : '#6cf5ff'
      c.beginPath()
      c.arc(bx, by, 3.2 - i * 0.4, 0, Math.PI * 2)
      c.fill()
    }
  }
  c.fillStyle = ink
  c.fillRect(propX - 3, -bladeH - 1, 6, bladeH * 2 + 2)
  c.fillStyle = s.turboTicks > 0 ? '#ffe95c' : '#35d0e8'
  c.fillRect(propX - 2, -bladeH, 4, bladeH * 2)

  // Top periscope / conning tower
  c.fillStyle = ink
  c.fillRect(-10, -subRadiusY - 9, 20, 11)
  c.fillStyle = '#1d8fa3'
  c.fillRect(-8, -subRadiusY - 7, 16, 8)
  c.fillStyle = '#ffcf3c'
  c.fillRect(-2, -subRadiusY - 14, 4, 8)
  c.fillRect(0, -subRadiusY - 14, 7, 3)

  // Outer yellow-and-teal submarine hull
  c.globalAlpha = blink ? 0.6 : 1
  c.fillStyle = ink
  c.beginPath()
  c.ellipse(0, 0, subRadiusX + 2, subRadiusY + 2, 0, 0, Math.PI * 2)
  c.fill()

  c.fillStyle = '#ffcf3c'
  c.beginPath()
  c.ellipse(0, 0, subRadiusX, subRadiusY, 0, 0, Math.PI * 2)
  c.fill()

  // Teal racing stripe / hull trim
  c.strokeStyle = '#1b99ad'
  c.lineWidth = 4
  c.beginPath()
  c.ellipse(0, 0, subRadiusX - 3, subRadiusY - 3, 0, 0, Math.PI * 2)
  c.stroke()

  // Front headlight beam
  c.fillStyle = 'rgba(255, 250, 180, 0.2)'
  c.beginPath()
  c.moveTo(subRadiusX - 2, -5)
  c.lineTo(subRadiusX + 42, -22)
  c.lineTo(subRadiusX + 42, 22)
  c.lineTo(subRadiusX - 2, 5)
  c.closePath()
  c.fill()

  // Cozy cutaway interior cabin
  c.fillStyle = ink
  c.beginPath()
  c.ellipse(0, 0, 36, 22, 0, 0, Math.PI * 2)
  c.fill()

  c.fillStyle = '#1b2c4a'
  c.beginPath()
  c.ellipse(0, 0, 34, 20, 0, 0, Math.PI * 2)
  c.fill()

  // Deck walkway & vertical center ladder
  c.fillStyle = '#2d476e'
  c.fillRect(-31, -3, 62, 6)
  c.fillStyle = '#3b5c8a'
  c.fillRect(-3, -18, 6, 36)
  c.fillStyle = '#7ea4d4'
  for (let ly = -14; ly <= 14; ly += 5) {
    c.fillRect(-2, ly, 4, 1.5)
  }

  // 4 Stations inside the cabin
  drawStationIcon(c, stations.helm.x, stations.helm.y, 'helm', s.subVx * s.subVx + s.subVy * s.subVy > 0.08)
  drawStationIcon(c, stations.shield.x, stations.shield.y, 'shield', s.shieldActive)
  drawStationIcon(c, stations.cannon.x, stations.cannon.y, 'cannon', s.cannonActive)
  drawStationIcon(c, stations.wrench.x, stations.wrench.y, 'wrench', s.wrenchActive)

  // Hull leaks spraying water inside the cabin
  for (const leak of s.leaks) {
    c.fillStyle = '#38d8ff'
    c.beginPath()
    c.arc(leak.x, leak.y, 2.5, 0, Math.PI * 2)
    c.fill()
    const spray = (s.ticks % 6) * 1.4
    c.strokeStyle = '#9cf5ff'
    c.lineWidth = 1.2
    c.beginPath()
    c.moveTo(leak.x, leak.y)
    c.lineTo(leak.x * 0.55, leak.y * 0.55 + spray * 0.4)
    c.stroke()
  }

  // Repair progress bar above wrench station
  if (s.repairProgress > 0) {
    const bw = 20
    c.fillStyle = ink
    c.fillRect(stations.wrench.x - bw / 2 - 1, stations.wrench.y - 14, bw + 2, 4)
    c.fillStyle = '#7cff8f'
    c.fillRect(stations.wrench.x - bw / 2, stations.wrench.y - 13, (bw * s.repairProgress) / 100, 2)
  }

  // Crew members inside the submarine
  for (const [id, p] of s.players) {
    if (!p.active) {
      continue
    }
    drawCrewMember(c, p.x, p.y, colorFor(id), p.station !== 'deck')
  }

  c.globalAlpha = 1

  // Exterior Bubble Cannon turret
  const cx = Math.cos(s.cannonAngle) * (subRadiusX - 4)
  const cy = Math.sin(s.cannonAngle) * (subRadiusY + 1)
  c.save()
  c.translate(cx, cy)
  c.rotate(s.cannonAngle)
  c.fillStyle = ink
  c.fillRect(-3, -4, 12, 8)
  c.fillStyle = s.cannonActive ? '#ff8b66' : '#d95b4c'
  c.fillRect(-2, -3, 10, 6)
  c.fillStyle = '#9cfaff'
  c.fillRect(6, -2, 3, 4)
  c.restore()

  // Exterior Energy Shield Arc
  const shieldRx = subRadiusX + 8
  const shieldRy = subRadiusY + 8
  const startA = s.shieldAngle - s.shieldHalfArc
  const endA = s.shieldAngle + s.shieldHalfArc
  c.strokeStyle = s.shieldFlashTicks > 0 ? '#ffffff' : s.shieldActive ? '#5cf8ff' : 'rgba(92, 248, 255, 0.42)'
  c.lineWidth = s.shieldActive || s.shieldFlashTicks > 0 ? 4.5 : 2.5
  c.lineCap = 'round'
  c.beginPath()
  c.ellipse(0, 0, shieldRx, shieldRy, 0, startA, endA)
  c.stroke()

  if (s.shieldActive) {
    c.strokeStyle = 'rgba(255, 255, 255, 0.85)'
    c.lineWidth = 1.5
    c.beginPath()
    c.ellipse(0, 0, shieldRx, shieldRy, 0, startA + 0.1, endA - 0.1)
    c.stroke()
  }

  c.restore()
}

function drawOffscreenPointer(
  c: CanvasRenderingContext2D,
  targetX: number,
  targetY: number,
  camX: number,
  camY: number,
  color: string,
  ticks: number
): void {
  const sx = targetX - camX
  const sy = targetY - camY
  if (sx >= 14 && sx <= viewWidth - 14 && sy >= 24 && sy <= viewHeight - 14) {
    return
  }
  const cx = viewWidth / 2
  const cy = viewHeight / 2
  const angle = Math.atan2(sy - cy, sx - cx)
  const edgeX = Math.max(16, Math.min(viewWidth - 16, cx + Math.cos(angle) * 126))
  const edgeY = Math.max(28, Math.min(viewHeight - 16, cy + Math.sin(angle) * 96))
  const pulse = Math.sin(ticks * 0.2) * 2

  c.save()
  c.translate(edgeX + Math.cos(angle) * pulse, edgeY + Math.sin(angle) * pulse)
  c.rotate(angle)
  c.fillStyle = ink
  c.beginPath()
  c.moveTo(8, 0)
  c.lineTo(-5, -6)
  c.lineTo(-2, 0)
  c.lineTo(-5, 6)
  c.closePath()
  c.fill()
  c.fillStyle = color
  c.beginPath()
  c.moveTo(6, 0)
  c.lineTo(-3.5, -4)
  c.lineTo(-1.5, 0)
  c.lineTo(-3.5, 4)
  c.closePath()
  c.fill()
  c.restore()
}

function drawHud(c: CanvasRenderingContext2D, s: Submarine): void {
  // Top-left: Hull Hearts
  for (let i = 0; i < s.maxHull; i++) {
    const hx = 10 + i * 11
    const hy = 9
    c.fillStyle = ink
    c.fillRect(hx - 1, hy - 1, 9, 8)
    c.fillStyle = i < s.hull ? '#ff4a6e' : '#323a5c'
    c.fillRect(hx, hy, 3, 3)
    c.fillRect(hx + 4, hy, 3, 3)
    c.fillRect(hx, hy + 2, 7, 3)
    c.fillRect(hx + 1, hy + 4, 5, 2)
    c.fillRect(hx + 2, hy + 5, 3, 1)
  }

  // Turbo meter right under hull hearts when active
  if (s.turboTicks > 0) {
    c.fillStyle = ink
    c.fillRect(9, 19, 44, 5)
    c.fillStyle = '#ffe95c'
    c.fillRect(10, 20, Math.round((42 * s.turboTicks) / 150), 3)
  }

  // Top-center: Crystal Cage icons
  const totalCages = s.level.cages.length
  const cracked = totalCages - s.cages.length
  const startX = Math.floor(viewWidth / 2 - (totalCages * 10) / 2)
  for (let i = 0; i < totalCages; i++) {
    const cx = startX + i * 10 + 4
    const cy = 11
    c.fillStyle = i < cracked ? '#ffe96b' : '#4ff3ff'
    c.strokeStyle = ink
    c.lineWidth = 1.5
    c.beginPath()
    c.moveTo(cx, cy - 5)
    c.lineTo(cx + 4, cy)
    c.lineTo(cx, cy + 5)
    c.lineTo(cx - 4, cy)
    c.closePath()
    c.fill()
    c.stroke()
  }

  // Top-right: Sonar Minimap
  const mapW = 54
  const mapH = 30
  const mapX = viewWidth - mapW - 6
  const mapY = 6
  c.fillStyle = 'rgba(14, 22, 48, 0.72)'
  c.fillRect(mapX, mapY, mapW, mapH)
  c.strokeStyle = '#5cf4ff'
  c.lineWidth = 1
  c.strokeRect(mapX, mapY, mapW, mapH)

  // Cages on minimap
  c.fillStyle = '#6cf5ff'
  for (const cage of s.cages) {
    c.fillRect(mapX + (cage.x / worldWidth) * mapW - 1, mapY + (cage.y / worldHeight) * mapH - 1, 2.5, 2.5)
  }

  // Rescue animal on minimap
  c.fillStyle = s.rescueUnlocked ? '#ffe96b' : '#ff8ec8'
  c.fillRect(
    mapX + (s.level.rescue.x / worldWidth) * mapW - 1.5,
    mapY + (s.level.rescue.y / worldHeight) * mapH - 1.5,
    3.5,
    3.5
  )

  // Submarine on minimap
  c.fillStyle = '#ffffff'
  c.fillRect(mapX + (s.subX / worldWidth) * mapW - 2, mapY + (s.subY / worldHeight) * mapH - 1.5, 4, 3)
}

export function drawSub({
  c,
  s,
  progress,
  colorFor = (id) => colors[id] ?? '#ffffff',
}: {
  c: CanvasRenderingContext2D
  s: Submarine
  progress: number
  colorFor?: (id: number) => string
}): void {
  const clampedProgress = Math.max(0, Math.min(1, progress))
  const subX = s.prevSubX + (s.subX - s.prevSubX) * clampedProgress
  const subY = s.prevSubY + (s.subY - s.prevSubY) * clampedProgress

  const camX = Math.max(0, Math.min(worldWidth - viewWidth, subX - viewWidth / 2))
  const camY = Math.max(0, Math.min(worldHeight - viewHeight, subY - viewHeight / 2))

  const palette = zonePalettes[s.levelIndex % zonePalettes.length] ?? coralPalette
  c.imageSmoothingEnabled = false

  drawOceanBackground(c, palette, camX, camY, s.ticks, s.levelIndex)

  // Floating pearls
  for (const pearl of s.pearls) {
    if (!pearl.collected) {
      drawPearl(c, pearl.x - camX, pearl.y - camY, s.ticks)
    }
  }

  // Crystal cages
  for (const cage of s.cages) {
    drawCage(c, cage.x - camX, cage.y - camY, cage.hp, s.ticks)
  }

  // Trapped / freed ocean animal
  drawOceanAnimal(
    c,
    s.level.rescue.x - camX,
    s.level.rescue.y - camY,
    s.level.animal,
    s.rescueUnlocked,
    s.stage === 'won',
    s.ticks
  )

  // Hazards
  for (const h of s.hazards) {
    drawHazard(c, h.x - camX, h.y - camY, h.radius, h.kind, s.ticks, h.phase)
  }

  // Bubble-sonar bolts
  for (const bolt of s.bolts) {
    const bx = bolt.x - camX
    const by = bolt.y - camY
    c.fillStyle = ink
    c.beginPath()
    c.arc(bx, by, 4.5, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = bolt.color
    c.beginPath()
    c.arc(bx, by, 3.2, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#ffffff'
    c.fillRect(bx - 1.5, by - 1.5, 1.5, 1.5)
  }

  // The cooperative submarine
  drawSubmarine(c, s, subX - camX, subY - camY, colorFor)

  // Sparkle / pop / shield / heal bursts
  for (const burst of s.bursts) {
    const t = Math.min(1, (s.ticks - burst.tick + clampedProgress) / 14)
    const bx = burst.x - camX
    const by = burst.y - camY
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + t * 0.5
      const r = 4 + t * 16
      const size = Math.max(1, 3.5 - t * 2.5)
      c.fillStyle = burst.color
      c.fillRect(bx + Math.cos(a) * r - size / 2, by + Math.sin(a) * r - size / 2, size, size)
    }
  }

  // Off-screen objective pointer
  const firstCage = s.cages[0]
  if (firstCage !== undefined) {
    drawOffscreenPointer(c, firstCage.x, firstCage.y, camX, camY, '#5cf8ff', s.ticks)
  } else if (s.stage === 'play') {
    drawOffscreenPointer(c, s.level.rescue.x, s.level.rescue.y, camX, camY, '#ffe96b', s.ticks)
  }

  // Clean visual HUD & sonar minimap
  drawHud(c, s)
}
