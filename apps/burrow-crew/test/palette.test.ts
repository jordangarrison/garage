import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import { describe, expect, it } from 'vitest'

import { ColorBook, colorHex, parseColors, playerColors, serializeColors } from '../src/palette'

describe('playerColors and colorHex', () => {
  it('defines 12 distinct kid-friendly colors with matching ids', () => {
    expect(playerColors).toHaveLength(12)
    expect(Arr.map(playerColors, (color) => color.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(new Set(Arr.map(playerColors, (color) => color.hex)).size).toBe(12)
    expect(new Set(Arr.map(playerColors, (color) => color.name)).size).toBe(12)
  })

  it('returns the hex for valid color ids and falls back to Gold for invalid ids', () => {
    expect(colorHex(0)).toBe('#ffcf44')
    expect(colorHex(3)).toBe('#acff72')
    expect(colorHex(11)).toBe('#e6ff5c')
    expect(colorHex(-1)).toBe('#ffcf44')
    expect(colorHex(12)).toBe('#ffcf44')
    expect(colorHex(1.5)).toBe('#ffcf44')
    expect(colorHex(Number.NaN)).toBe('#ffcf44')
  })
})

describe('ColorBook', () => {
  it('assigns default seat colors and skips colors already taken by other seats', () => {
    const book = new ColorBook()
    expect(book.assign(0, 'p0')).toBe(0)
    expect(book.assign(1, 'p1')).toBe(1)
    expect(Option.getOrUndefined(book.pick(1, 'p1', 2))).toBe(2)

    // Seat 2 defaults to 2, which is taken by seat 1, so it advances to 3.
    expect(book.assign(2, 'p2')).toBe(3)
    expect(book.colorOf(0)).toBe(0)
    expect(book.colorOf(1)).toBe(2)
    expect(book.colorOf(2)).toBe(3)
    expect(book.taken()).toEqual([0, 2, 3])
  })

  it('falls back to seat modulo palette length for unassigned seats', () => {
    const book = new ColorBook()
    expect(book.colorOf(4)).toBe(4)
    expect(book.colorOf(13)).toBe(1)
  })

  it('rejects invalid color ids and colors held by another seat', () => {
    const book = new ColorBook()
    book.assign(0, 'p0')
    book.assign(1, 'p1')

    expect(Option.getOrUndefined(book.pick(1, 'p1', 0))).toBeUndefined()
    expect(Option.getOrUndefined(book.pick(1, 'p1', -1))).toBeUndefined()
    expect(Option.getOrUndefined(book.pick(1, 'p1', 12))).toBeUndefined()
    expect(Option.getOrUndefined(book.pick(1, 'p1', 2.5))).toBeUndefined()

    // Picking the seat's own current color succeeds.
    expect(Option.getOrUndefined(book.pick(1, 'p1', 1))).toBe(1)
    // Picking an unused color updates the hold and frees the previous color.
    expect(Option.getOrUndefined(book.pick(1, 'p1', 6))).toBe(6)
    expect(book.taken()).toEqual([0, 6])
  })

  it('restores a returning controller preference after release when available', () => {
    const book = new ColorBook()
    book.assign(2, 'alice')
    expect(Option.getOrUndefined(book.pick(2, 'alice', 7))).toBe(7)

    book.release(2)
    expect(book.taken()).toEqual([])

    // Alice reconnects on a different seat and gets her preferred White (7).
    expect(book.assign(4, 'alice')).toBe(7)
    expect(book.colorOf(4)).toBe(7)
  })

  it('falls back to the first unused color when a returning controller preference is taken', () => {
    const book = new ColorBook()
    book.assign(2, 'alice')
    expect(Option.getOrUndefined(book.pick(2, 'alice', 5))).toBe(5)
    book.release(2)

    book.assign(0, 'bob')
    expect(Option.getOrUndefined(book.pick(0, 'bob', 5))).toBe(5)

    // Alice's preferred color 5 is now taken by seat 0, so she gets seat 2's default (2).
    expect(book.assign(2, 'alice')).toBe(2)

    // Once bob releases 5 and alice reconnects again, her saved preference still restores.
    book.release(0)
    book.release(2)
    expect(book.assign(3, 'alice')).toBe(5)
  })

  it('serializes active seat assignments in seat order', () => {
    const book = new ColorBook()
    expect(book.serialize()).toBe('')
    book.assign(2, 'p2')
    book.assign(0, 'p0')
    book.pick(2, 'p2', 6)
    book.assign(1, 'p1')
    book.pick(1, 'p1', 3)
    expect(book.serialize()).toBe('0:0,1:3,2:6')
  })
})

describe('serializeColors and parseColors', () => {
  it('round-trips valid seat color maps', () => {
    const input = M.empty<number, number>()
    M.set(input, 2, 6)
    M.set(input, 0, 0)
    M.set(input, 1, 3)

    const encoded = serializeColors(input)
    expect(encoded).toBe('0:0,1:3,2:6')

    const parsed = parseColors(encoded)
    expect(Option.getOrUndefined(M.get(parsed, 0))).toBe(0)
    expect(Option.getOrUndefined(M.get(parsed, 1))).toBe(3)
    expect(Option.getOrUndefined(M.get(parsed, 2))).toBe(6)
    expect(M.size(parsed)).toBe(3)
  })

  it('safely ignores malformed entries and out-of-range colors', () => {
    expect(M.size(parseColors(''))).toBe(0)
    expect(M.size(parseColors('   '))).toBe(0)

    const parsed = parseColors('0:0, bad, 1:99, -1:2, 2:3.5, 3:abc, 4:7, 5:1:2, :4, 6:')
    expect(M.size(parsed)).toBe(2)
    expect(Option.getOrUndefined(M.get(parsed, 0))).toBe(0)
    expect(Option.getOrUndefined(M.get(parsed, 4))).toBe(7)
    expect(serializeColors(parsed)).toBe('0:0,4:7')
  })
})
