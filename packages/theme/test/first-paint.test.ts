// @effect-diagnostics-next-line nodeBuiltinImport:off -- Read the static HTML fixtures in a synchronous Vitest test.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'

import {
  ThemePreset,
  readSuiteThemeSettings,
  readThemePreference,
  resolvePaletteTheme,
  resolveTheme,
  themeColorFor,
} from '../src/index.js'

it('keeps the Hub and Planner inline scripts in sync with runtime theme resolution', () => {
  Arr.forEach(['hub', 'planner'] as const, (app) => {
    const path = new URL(`../../../apps/${app}/web/index.html`, import.meta.url)
    const script = /<script>([\s\S]*?)<\/script>/u.exec(readFileSync(path, 'utf8'))?.[1]
    assert.isDefined(script)
    Arr.forEach(ThemePreset.literals, (themePreset) => {
      const encoded = `{"themePreset":"${themePreset}","customBgHex":"#102030","customAccentHex":"#F3ACCE"}`
      const storage = new Map([
        [`${app}-theme`, 'dark'],
        ['garage-palette', encoded],
      ])
      const getItem = (key: string) => storage.get(key) ?? null
      const settings = readSuiteThemeSettings(getItem)
      const display = { dataset: {}, style: { setProperty: () => undefined, colorScheme: '' } }
      const meta = { content: '' }
      runInNewContext(script, {
        localStorage: { getItem },
        window: { matchMedia: () => ({ matches: false }) },
        document: { documentElement: display, querySelector: () => meta },
      })
      const preference = readThemePreference(`${app}-theme`)(getItem)
      const theme = resolvePaletteTheme({ theme: resolveTheme({ preference, systemDark: false }), settings })
      assert.deepStrictEqual(display.dataset, { theme, palette: themePreset })
      assert.strictEqual(display.style.colorScheme, theme)
      assert.strictEqual(meta.content, themeColorFor(theme, settings))
    })
  })
})
