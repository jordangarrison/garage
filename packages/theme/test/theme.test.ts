import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import * as Rec from 'effect/Record'
import * as Stream from 'effect/Stream'
import { afterEach, vi } from 'vitest'

import {
  ApplyTheme,
  BrowserThemeChange,
  customPalette,
  defaultSuiteThemeSettings,
  nextThemePreference,
  readSuiteThemeSettings,
  readThemePreference,
  resolvePaletteTheme,
  resolveTheme,
  systemThemeSubscription,
  themeColorFor,
  writeSuiteThemeSettings,
} from '../src/index.js'

const custom = { themePreset: 'custom', customBgHex: '#777777', customAccentHex: '#757575' } as const

const browser = () => {
  const storage = new Map<string, string>()
  const read = (key: string) => storage.get(key) ?? null
  const setAttribute = vi.fn()
  const css = new Map<string, string>()
  const root = {
    dataset: { theme: '', palette: '' },
    style: { colorScheme: '', setProperty: (key: string, value: string) => css.set(key, value) },
  }
  const media = Object.assign(new EventTarget(), { matches: false })
  const window = Object.assign(new EventTarget(), {
    localStorage: { getItem: read, setItem: (key: string, value: string) => storage.set(key, value) },
    matchMedia: () => media,
  })
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', { documentElement: root, querySelector: () => ({ setAttribute }) })
  return { storage, read, setAttribute, css, root, media, window }
}

const blocked = () => {
  throw new DOMException('Storage blocked', 'SecurityError')
}

afterEach(() => vi.unstubAllGlobals())

it('resolves system, explicit choices, and named palettes', () => {
  assert.strictEqual(resolveTheme({ preference: 'system', systemDark: true }), 'dark')
  assert.strictEqual(resolveTheme({ preference: 'light', systemDark: true }), 'light')
  assert.strictEqual(nextThemePreference('system'), 'light')
  assert.strictEqual(nextThemePreference('light'), 'dark')
  assert.strictEqual(nextThemePreference('dark'), 'system')
  assert.strictEqual(
    resolvePaletteTheme({ theme: 'light', settings: { ...defaultSuiteThemeSettings, themePreset: 'charcoal' } }),
    'dark'
  )
  assert.strictEqual(
    resolvePaletteTheme({ theme: 'dark', settings: { ...defaultSuiteThemeSettings, themePreset: 'pink' } }),
    'light'
  )
  assert.strictEqual(themeColorFor('dark', defaultSuiteThemeSettings), '#141416')
  assert.strictEqual(themeColorFor('light', custom), '#777777')
})

it('chooses contrasting ink separately for custom canvas and accent, including near the cutoff', () => {
  assert.deepStrictEqual(customPalette(custom), {
    canvas: '#777777',
    accent: '#757575',
    ink: '#000000',
    onAccent: '#FFFFFF',
    tint: '#FFFFFF',
  })
  assert.strictEqual(resolvePaletteTheme({ theme: 'light', settings: { ...custom, customBgHex: '#102030' } }), 'dark')
})

it('reads a legacy preference only when the shared key is absent and validates the palette cache', () => {
  const { read, storage } = browser()
  const hubPreference = readThemePreference('hub-theme')
  const plannerPreference = readThemePreference('planner-theme')
  storage.set('hub-theme', 'dark')
  storage.set('planner-theme', 'light')
  assert.strictEqual(hubPreference(read), 'dark')
  assert.strictEqual(plannerPreference(read), 'light')
  assert.isFalse(storage.has('garage-theme'))
  storage.set('garage-theme', 'light')
  assert.strictEqual(hubPreference(read), 'light')
  storage.set('garage-theme', 'invalid')
  assert.strictEqual(hubPreference(read), 'system')
  assert.strictEqual(hubPreference(blocked), 'system')
  assert.deepStrictEqual(readSuiteThemeSettings(blocked), defaultSuiteThemeSettings)
  writeSuiteThemeSettings(custom)
  assert.deepStrictEqual(readSuiteThemeSettings(read), custom)
  storage.set('garage-palette', '{"themePreset":"custom","customBgHex":"red","customAccentHex":null}')
  assert.deepStrictEqual(readSuiteThemeSettings(read), defaultSuiteThemeSettings)
  storage.set('garage-palette', 'not JSON')
  assert.deepStrictEqual(readSuiteThemeSettings(read), defaultSuiteThemeSettings)
})

it.effect('applies custom theme attributes and CSS, and persists only the requested values', () =>
  Effect.gen(function* () {
    const { root, css, setAttribute, storage } = browser()
    const state = { preference: 'dark', systemDark: false } as const
    yield* ApplyTheme.make({ state, settings: custom, save: false, cache: true }).effect
    assert.deepStrictEqual(root.dataset, { theme: 'light', palette: 'custom' })
    assert.strictEqual(root.style.colorScheme, 'light')
    assert.deepStrictEqual(Rec.fromEntries(css), {
      '--garage-custom-bg': '#777777',
      '--garage-custom-accent': '#757575',
      '--garage-custom-ink': '#000000',
      '--garage-custom-on-accent': '#FFFFFF',
      '--garage-custom-tint': '#FFFFFF',
    })
    assert.deepStrictEqual(setAttribute.mock.lastCall, ['content', '#777777'])
    assert.isFalse(storage.has('garage-theme'))
    assert.deepStrictEqual(readSuiteThemeSettings(), custom)
    yield* ApplyTheme.make({ state, settings: defaultSuiteThemeSettings, save: true }).effect
    assert.deepStrictEqual(root.dataset, { theme: 'dark', palette: 'system' })
    assert.deepStrictEqual(setAttribute.mock.lastCall, ['content', '#141416'])
    assert.strictEqual(storage.get('garage-theme'), 'dark')
    assert.deepStrictEqual(readSuiteThemeSettings(), custom)
  })
)

it.effect('observes OS and shared storage changes, but not subsequent writes to legacy keys', () =>
  Effect.gen(function* () {
    const { media, window, storage } = browser()
    const queue = yield* Queue.unbounded<typeof BrowserThemeChange.Type>()
    const subscription = systemThemeSubscription('hub-theme')((change) => change)
    yield* subscription.stream.pipe(
      Stream.runForEach((change) => Queue.offer(queue, change)),
      Effect.forkScoped
    )
    const initialSystem = yield* Queue.take(queue)
    const initialPreference = yield* Queue.take(queue)
    const initialPalette = yield* Queue.take(queue)
    assert.deepStrictEqual(initialSystem, BrowserThemeChange.SystemChanged({ systemDark: false }))
    assert.deepStrictEqual(initialPreference, BrowserThemeChange.PreferenceChanged({ preference: 'system' }))
    assert.deepStrictEqual(initialPalette, BrowserThemeChange.PaletteChanged({ settings: defaultSuiteThemeSettings }))
    media.dispatchEvent(Object.assign(new Event('change'), { matches: true }))
    storage.set('hub-theme', 'light')
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'hub-theme' }))
    storage.set('garage-theme', 'dark')
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'garage-theme' }))
    writeSuiteThemeSettings(custom)
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'garage-palette' }))
    const system = yield* Queue.take(queue)
    const preference = yield* Queue.take(queue)
    const palette = yield* Queue.take(queue)
    assert.deepStrictEqual(system, BrowserThemeChange.SystemChanged({ systemDark: true }))
    assert.deepStrictEqual(preference, BrowserThemeChange.PreferenceChanged({ preference: 'dark' }))
    assert.deepStrictEqual(palette, BrowserThemeChange.PaletteChanged({ settings: custom }))
  })
)
