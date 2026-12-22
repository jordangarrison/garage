import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Str from 'effect/String'

export interface PlayerColor {
  readonly id: number
  readonly name: string
  readonly hex: string
}

const defaultColor: PlayerColor = { id: 0, name: 'Gold', hex: '#ffcf44' }

export const playerColors: ReadonlyArray<PlayerColor> = [
  defaultColor,
  { id: 1, name: 'Cyan', hex: '#53edff' },
  { id: 2, name: 'Pink', hex: '#fd86bf' },
  { id: 3, name: 'Lime', hex: '#acff72' },
  { id: 4, name: 'Purple', hex: '#bc99ff' },
  { id: 5, name: 'Orange', hex: '#ff8851' },
  { id: 6, name: 'White', hex: '#fff5da' },
  { id: 7, name: 'Red', hex: '#ff5469' },
  { id: 8, name: 'Mint', hex: '#3ee8b5' },
  { id: 9, name: 'Peach', hex: '#ffd1a9' },
  { id: 10, name: 'Blue', hex: '#78a6ff' },
  { id: 11, name: 'Lemon', hex: '#e6ff5c' },
]

const nonNegativeIntegerPattern = /^\d+$/

function isValidColorId(colorId: number): boolean {
  return Number.isInteger(colorId) && colorId >= 0 && colorId < playerColors.length
}

function defaultColorForSeat(seat: number): number {
  const count = playerColors.length
  return ((Math.trunc(seat) % count) + count) % count
}

export function colorHex(colorId: number): string {
  if (!isValidColorId(colorId)) {
    return defaultColor.hex
  }
  return Option.getOrElse(
    Option.map(Arr.get(playerColors, colorId), (color) => color.hex),
    () => defaultColor.hex
  )
}

const bySeat: Order.Order<readonly [number, number]> = Order.mapInput(Order.Number, (entry) => entry[0])

export function serializeColors(colors: M.MutableHashMap<number, number>): string {
  const valid = Arr.filter(
    Array.from(colors),
    ([seat, colorId]) => Number.isSafeInteger(seat) && seat >= 0 && isValidColorId(colorId)
  )
  const sorted = Arr.sort(valid, bySeat)
  return Arr.join(
    Arr.map(sorted, ([seat, colorId]) => `${seat}:${colorId}`),
    ','
  )
}

export function parseColors(raw: string): M.MutableHashMap<number, number> {
  const colors = M.empty<number, number>()
  const trimmed = Str.trim(raw)
  if (trimmed.length === 0) {
    return colors
  }
  for (const token of Str.split(trimmed, ',')) {
    const parts = Str.split(Str.trim(token), ':')
    if (parts.length !== 2) {
      continue
    }
    const seatPart = Str.trim(parts[0] ?? '')
    const colorPart = Str.trim(parts[1] ?? '')
    if (!nonNegativeIntegerPattern.test(seatPart) || !nonNegativeIntegerPattern.test(colorPart)) {
      continue
    }
    const seat = Number(seatPart)
    const colorId = Number(colorPart)
    if (Number.isSafeInteger(seat) && isValidColorId(colorId)) {
      M.set(colors, seat, colorId)
    }
  }
  return colors
}

// Tracks active seat color holds and remembers each controller's chosen color across reconnects.
export class ColorBook {
  private seatColors = M.empty<number, number>()
  private controllerPrefs = M.empty<string, number>()

  private isTakenByOther(seat: number, colorId: number): boolean {
    for (const [otherSeat, otherColor] of this.seatColors) {
      if (otherSeat !== seat && otherColor === colorId) {
        return true
      }
    }
    return false
  }

  assign(seat: number, controller: string): number {
    const preferred = M.get(this.controllerPrefs, controller)
    if (Option.isSome(preferred) && isValidColorId(preferred.value) && !this.isTakenByOther(seat, preferred.value)) {
      M.set(this.seatColors, seat, preferred.value)
      return preferred.value
    }

    const start = defaultColorForSeat(seat)
    for (let offset = 0; offset < playerColors.length; offset++) {
      const candidate = (start + offset) % playerColors.length
      if (!this.isTakenByOther(seat, candidate)) {
        M.set(this.seatColors, seat, candidate)
        return candidate
      }
    }

    M.set(this.seatColors, seat, start)
    return start
  }

  pick(seat: number, controller: string, colorId: number): Option.Option<number> {
    if (!isValidColorId(colorId) || this.isTakenByOther(seat, colorId)) {
      return Option.none()
    }
    M.set(this.seatColors, seat, colorId)
    M.set(this.controllerPrefs, controller, colorId)
    return Option.some(colorId)
  }

  release(seat: number): void {
    M.remove(this.seatColors, seat)
  }

  colorOf(seat: number): number {
    return Option.getOrElse(M.get(this.seatColors, seat), () => defaultColorForSeat(seat))
  }

  taken(): ReadonlyArray<number> {
    const values = Arr.sort(Array.from(M.values(this.seatColors)), Order.Number)
    return Arr.dedupe(values)
  }

  serialize(): string {
    return serializeColors(this.seatColors)
  }
}
