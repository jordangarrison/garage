import type { PaintColor, StickerColor } from '@garage/cube'
import * as Arr from 'effect/Array'

// Scan around the equator first. CubeState stores U R F D L B.
export const faces = [
  { index: 2, name: 'Front', hint: 'Choose your front and top. Keep these as your reference.' },
  { index: 1, name: 'Right', hint: '↶ Bring the right side to the camera. Keep the top up.' },
  { index: 5, name: 'Back', hint: '↶ Turn the whole cube left again. Keep the top up.' },
  { index: 4, name: 'Left', hint: '↶ Turn left once more. Keep the top up.' },
  { index: 0, name: 'Top', hint: 'Return to the front. Tip the top toward the camera, with the front below it.' },
  { index: 3, name: 'Bottom', hint: 'Return to the front. Tip the bottom toward the camera, with the front above it.' },
] as const

const stickerColor = (r: number, g: number, b: number): StickerColor | '_' => {
  const peak = Math.max(r, g, b)
  const spread = peak - Math.min(r, g, b)
  if (peak < 45) {
    return '_'
  }
  if (spread < peak * 0.24) {
    return peak >= 155 || (peak >= 90 && spread < peak * 0.045) ? 'W' : '_'
  }
  const hue = 60 * (peak === r ? (g - b) / spread : peak === g ? 2 + (b - r) / spread : 4 + (r - g) / spread)
  if (hue < 14 || hue >= 300) {
    return 'R'
  }
  if (hue < 43) {
    return 'O'
  }
  if (hue < 82) {
    return 'Y'
  }
  return hue < 176 ? 'G' : 'B'
}

export type RGB = readonly [number, number, number]
export interface Reference {
  readonly rgb: RGB
  readonly color: StickerColor
}

const distance = (a: RGB, b: RGB) => {
  const x = Math.max(...a, 1)
  const y = Math.max(...b, 1)
  // Normalize exposure, but keep brightness as a cue for near-neutral stickers.
  const neutral = Math.min(...a) / x > 0.76 || Math.min(...b) / y > 0.76
  return Math.hypot(a[0] / x - b[0] / y, a[1] / x - b[1] / y, a[2] / x - b[2] / y, neutral ? (x - y) / 380 : 0)
}

const classify = (rgb: RGB, refs: ReadonlyArray<Reference>): PaintColor => {
  const peak = Math.max(...rgb)
  if (peak < 45) {
    return '_'
  }
  const neutral = Math.min(...rgb) / peak > 0.76
  let best = neutral ? 0.085 : 0.19
  let result = stickerColor(...rgb)
  let runnerUp = Infinity
  let matched = false
  for (const ref of refs) {
    const delta = distance(rgb, ref.rgb)
    if (delta < best) {
      if (matched && ref.color !== result) {
        runnerUp = best
      }
      best = delta
      result = ref.color
      matched = true
    } else if (ref.color !== result) {
      runnerUp = Math.min(runnerUp, delta)
    }
  }
  return matched && runnerUp - best < 0.025 ? '_' : result
}

export interface Reading {
  readonly color: PaintColor
  readonly rgb: RGB
}
export const sampleFace = ({
  data,
  size,
  refs = [],
}: {
  readonly data: Uint8ClampedArray
  readonly size: number
  readonly refs?: ReadonlyArray<Reference>
}): ReadonlyArray<Reading> =>
  Arr.makeBy(size * size, (i) => {
    const votes: Record<PaintColor, Array<RGB>> = { R: [], O: [], Y: [], G: [], B: [], W: [], _: [] }
    const x = (i % size) * 12 + 6
    const y = Math.floor(i / size) * 12 + 6
    for (const dy of [-2, 0, 2]) {
      for (const dx of [-2, 0, 2]) {
        const at = 4 * ((y + dy) * 12 * size + x + dx)
        const rgb: RGB = [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0]
        votes[classify(rgb, refs)].push(rgb)
      }
    }
    for (const color of ['R', 'O', 'Y', 'G', 'B', 'W', '_'] as const) {
      const group = votes[color]
      if (group.length >= 6) {
        const median = (c: number) =>
          Arr.sort(
            Arr.map(group, (p) => p[c] ?? 0),
            (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0)
          )[Math.floor(group.length / 2)] ?? 0
        return { color, rgb: [median(0), median(1), median(2)] as const }
      }
    }
    return { color: '_' as const, rgb: [0, 0, 0] as const }
  })

// A moving or obscured sticker must not reset the other stickers' progress.
export const consensus = (frames: ReadonlyArray<ReadonlyArray<Reading>>): ReadonlyArray<Reading> =>
  Arr.map(frames[0] ?? [], (_, i) => {
    for (const frame of frames) {
      const item = frame[i]
      if (item !== undefined && Arr.filter(frames, (f) => f[i]?.color === item.color).length > frames.length / 2) {
        return item
      }
    }
    return { color: '_' as const, rgb: [0, 0, 0] as const }
  })

export const calibratedColor = ({
  reading,
  refs,
}: {
  readonly reading: Reading
  readonly refs: ReadonlyArray<Reference>
}) => (refs.length === 0 ? reading.color : classify(reading.rgb, refs))

export const assembleScan = (captures: ReadonlyArray<ReadonlyArray<PaintColor>>): ReadonlyArray<PaintColor> =>
  Arr.flatMap([4, 1, 0, 5, 3, 2], (i) => captures[i] ?? [])
