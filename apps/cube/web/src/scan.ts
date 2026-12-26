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
    return peak >= 90 ? 'W' : '_'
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

// Sample nine points around each sticker center to avoid seams and reflections.
export const readFace = ({ data, size }: { readonly data: Uint8ClampedArray; readonly size: number }) =>
  Arr.makeBy(size * size, (i) => {
    const x = (i % size) * 12 + 6
    const y = Math.floor(i / size) * 12 + 6
    const votes = { R: 0, O: 0, Y: 0, G: 0, B: 0, W: 0, _: 0 }
    for (const dy of [-2, 0, 2]) {
      for (const dx of [-2, 0, 2]) {
        const at = 4 * ((y + dy) * 12 * size + x + dx)
        const color = stickerColor(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0)
        const count = votes[color] + 1
        if (count >= 6) {
          return color
        }
        votes[color] = count
      }
    }
    return '_' as const
  })

export const assembleScan = (captures: ReadonlyArray<ReadonlyArray<PaintColor>>): ReadonlyArray<PaintColor> =>
  Arr.flatMap([4, 1, 0, 5, 3, 2], (i) => captures[i] ?? [])
