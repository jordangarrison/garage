import { Router } from '@effect/ui'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { afterEach, vi } from 'vitest'

import { App } from '../src/App.js'
import { AppRoute } from '../src/routes.js'
import { defaultHubSettings } from '../src/rpc.js'
import { AppServicesLayer } from '../src/services.js'
import {
  customPalette,
  initialBrowserTheme,
  inkPalette,
  nextThemePreference,
  readThemePreference,
  resolvePaletteTheme,
  resolveTheme,
} from '../src/theme.js'
import { hubTestApi } from './rpc-fixture.js'

const themeButton = (name: string) => HtmlLocator.role('button', { name })

afterEach(() => {
  vi.unstubAllGlobals()
})

it('resolves System from the OS and leaves explicit choices alone', () => {
  assert.strictEqual(resolveTheme({ preference: 'system', systemDark: true }), 'dark')
  assert.strictEqual(resolveTheme({ preference: 'system', systemDark: false }), 'light')
  assert.strictEqual(resolveTheme({ preference: 'light', systemDark: true }), 'light')
  assert.strictEqual(resolveTheme({ preference: 'dark', systemDark: false }), 'dark')
})

it('uses a shared preset instead of the device theme, except for System', () => {
  assert.strictEqual(resolvePaletteTheme({ theme: 'dark', settings: defaultHubSettings }), 'dark')
  assert.strictEqual(
    resolvePaletteTheme({ theme: 'dark', settings: { ...defaultHubSettings, themePreset: 'pink' } }),
    'light'
  )
  assert.strictEqual(
    resolvePaletteTheme({ theme: 'light', settings: { ...defaultHubSettings, themePreset: 'charcoal' } }),
    'dark'
  )
  assert.strictEqual(
    resolvePaletteTheme({
      theme: 'light',
      settings: { ...defaultHubSettings, themePreset: 'custom', customBgHex: '#18101A' },
    }),
    'dark'
  )
})

it('chooses black or white for readable custom labels on both canvas and accent', () => {
  assert.deepStrictEqual(customPalette({ customBgHex: '#101017', customAccentHex: '#F3ACCE' }), {
    canvas: '#101017',
    accent: '#F3ACCE',
    ink: '#FFFFFF',
    onAccent: '#000000',
    tint: '#000000',
  })
  // Midtones near the crossover still meet 4.5:1 with the right ink.
  assert.deepStrictEqual(customPalette({ customBgHex: '#777777', customAccentHex: '#757575' }), {
    canvas: '#777777',
    accent: '#757575',
    ink: '#000000',
    onAccent: '#FFFFFF',
    tint: '#FFFFFF',
  })
})

it('cycles from System to Light to Dark and back', () => {
  assert.strictEqual(nextThemePreference('system'), 'light')
  assert.strictEqual(nextThemePreference('light'), 'dark')
  assert.strictEqual(nextThemePreference('dark'), 'system')
})

it('reads only valid preferences and defaults to System when storage is unavailable', () => {
  assert.strictEqual(
    readThemePreference((key) => (key === 'hub-theme' ? 'dark' : '')),
    'dark'
  )
  assert.strictEqual(
    readThemePreference(() => 'light'),
    'light'
  )
  assert.strictEqual(
    readThemePreference(() => 'system'),
    'system'
  )
  assert.strictEqual(
    readThemePreference(() => 'unknown'),
    'system'
  )
  assert.strictEqual(
    readThemePreference(() => ''),
    'system'
  )
  assert.strictEqual(
    readThemePreference(() => {
      throw new DOMException('Storage blocked', 'SecurityError')
    }),
    'system'
  )
})

it('uses the selected ink palette, with E-Ink taking precedence', () => {
  assert.deepStrictEqual(inkPalette({ theme: 'light', eink: false }), {
    background: '#FFFDF9',
    guideColor: '#EDE7DC',
    inkColor: '#18181B',
    strokeWidth: 2.6,
    showGuides: true,
  })
  assert.deepStrictEqual(inkPalette({ theme: 'dark', eink: false }), {
    background: '#1A1A1E',
    guideColor: '#2C2C33',
    inkColor: '#F4F2EE',
    strokeWidth: 2.6,
    showGuides: true,
  })
  const einkPalette = {
    background: '#FFFFFF',
    guideColor: '#FFFFFF',
    inkColor: '#000000',
    strokeWidth: 3.2,
    showGuides: false,
  }
  assert.deepStrictEqual(inkPalette({ theme: 'light', eink: true }), einkPalette)
  assert.deepStrictEqual(inkPalette({ theme: 'dark', eink: true }), einkPalette)
})

it.effect('saves a Home swatch to household settings and applies it over the device preference', () =>
  Effect.gen(function* () {
    const root = { dataset: { theme: '', palette: '' }, style: { colorScheme: '' } }
    const setAttribute = vi.fn()
    vi.stubGlobal('document', { documentElement: root, querySelector: () => ({ setAttribute }) })
    let settings: typeof defaultHubSettings = {
      ...defaultHubSettings,
      timezone: 'America/New_York',
      clockFormat: '24h',
    }
    const api = hubTestApi(
      Effect.succeed({
        'hub.bootstrap': () =>
          Effect.sync(() => ({ members: [], settings, demoMode: false, googleOAuthConfigured: false, feeds: [] })),
        'hub.updateSettings': (write) =>
          Effect.sync(() => {
            assert.deepStrictEqual(write, { ...settings, themePreset: 'pink' })
            settings = write
            return settings
          }),
      })
    )
    const context = yield* Layer.build(
      Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: '/' }),
        TestHost.layer(),
        AppServicesLayer.pipe(Layer.provideMerge(api))
      )
    )
    const play = yield* HtmlPlay.make(App, {
      route: AppRoute.Home(),
      initialNowMs: 1_796_472_000_000,
      offsetMinutes: 0,
      initialTheme: { preference: 'dark', systemDark: true },
    }).pipe(Effect.provide(context))
    yield* play.expect(themeButton('Pink')).toHaveAttribute('aria-pressed', 'false')
    assert.strictEqual(root.dataset.theme, 'dark')
    yield* play.click(themeButton('Pink'))
    assert.strictEqual(settings.themePreset, 'pink', TestHost.formatLog(play.root.log()))
    yield* play.expect(themeButton('Pink')).toHaveAttribute('aria-pressed', 'true')
    assert.strictEqual(root.dataset.theme, 'light')
    assert.strictEqual(root.dataset.palette, 'pink')
    assert.deepStrictEqual(setAttribute.mock.lastCall, ['content', '#FDF2F8'])
  })
)

it.effect('keeps the header, Appearance settings, and browser theme in sync with device choices and OS changes', () =>
  Effect.gen(function* () {
    const media = Object.assign(new EventTarget(), { matches: true })
    const changeOs = (matches: boolean) =>
      Effect.sync(() => {
        media.matches = matches
        media.dispatchEvent(Object.assign(new Event('change'), { matches }))
      }).pipe(Effect.andThen(TestHost.settle))
    const storage = new Map<string, string>()
    const root = { dataset: { theme: '' }, style: { colorScheme: '' } }
    const setAttribute = vi.fn()
    vi.stubGlobal('window', {
      matchMedia: (query: string) => {
        assert.strictEqual(query, '(prefers-color-scheme: dark)')
        return media
      },
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, value)
        },
      },
    })
    vi.stubGlobal('document', { documentElement: root, querySelector: () => ({ setAttribute }) })

    const context = yield* Layer.build(
      Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: '/settings' }),
        TestHost.layer(),
        AppServicesLayer.pipe(Layer.provideMerge(hubTestApi(Effect.succeed({}))))
      )
    )
    const play = yield* HtmlPlay.make(App, {
      route: AppRoute.Settings({ search: {} }),
      offsetMinutes: 0,
      initialNowMs: 1_796_472_000_000,
      initialTheme: initialBrowserTheme(),
    }).pipe(Effect.provide(context))
    const expectTheme = (theme: 'light' | 'dark') => {
      assert.strictEqual(root.dataset.theme, theme)
      assert.strictEqual(root.style.colorScheme, theme)
      assert.deepStrictEqual(setAttribute.mock.lastCall, ['content', theme === 'dark' ? '#141416' : '#FAF8F5'])
    }
    const expectStatus = (text: string) => play.expect(Locator.text(text, { exact: true })).toHaveCount(1)

    yield* expectStatus('Following system (Dark)')
    expectTheme('dark')
    assert.strictEqual(storage.has('hub-theme'), false)
    yield* changeOs(false).pipe(Effect.provide(context))
    yield* expectStatus('Following system (Light)')
    expectTheme('light')

    yield* play.click(themeButton('Theme: System. Switch to Light'))
    yield* expectStatus('Light theme')
    yield* changeOs(true).pipe(Effect.provide(context))
    expectTheme('light')
    assert.strictEqual(storage.get('hub-theme'), 'light')

    yield* play.click(themeButton('Dark'))
    yield* expectStatus('Dark theme')
    yield* play.expect(themeButton('Theme: Dark. Switch to System')).toHaveCount(1)
    expectTheme('dark')
    assert.strictEqual(initialBrowserTheme().preference, 'dark')

    yield* play.click(themeButton('System'))
    yield* expectStatus('Following system (Dark)')
    yield* play.expect(themeButton('Theme: System. Switch to Light')).toHaveCount(1)
    assert.strictEqual(storage.get('hub-theme'), 'system')
    yield* changeOs(false).pipe(Effect.provide(context))
    yield* expectStatus('Following system (Light)')
    expectTheme('light')
  })
)
