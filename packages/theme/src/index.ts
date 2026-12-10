import { Command, Subscription, UiSchema } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Fn from 'effect/Function'
import * as Option from 'effect/Option'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import { SuiteThemeSettings, defaultSuiteThemeSettings } from './contracts.js'

export {
  HexColor,
  SuiteSettings,
  SuiteSettingsRpcGroup,
  SuiteThemeSettings,
  ThemePreset,
  defaultSuiteThemeSettings,
} from './contracts.js'

export const ThemePreference = Schema.Literals(['system', 'light', 'dark'])
export type ThemePreference = typeof ThemePreference.Type
export const EffectiveTheme = Schema.Literals(['light', 'dark'])
export type EffectiveTheme = typeof EffectiveTheme.Type
export const ThemeState = Schema.Struct({ preference: ThemePreference, systemDark: Schema.Boolean })
export type ThemeState = typeof ThemeState.Type
export const themeLabels = { system: 'System', light: 'Light', dark: 'Dark' }

export const paletteLabels = {
  system: 'System',
  paper: 'Paper',
  charcoal: 'Charcoal',
  pink: 'Pink',
  lavender: 'Lavender',
  sage: 'Sage',
  sky: 'Sky',
  butter: 'Butter',
  custom: 'Custom',
}

const paletteCanvases = {
  paper: '#FAF8F5',
  charcoal: '#141416',
  pink: '#FDF2F8',
  lavender: '#F4F0FF',
  sage: '#EDF4EC',
  sky: '#EDF7FD',
  butter: '#FFF8DC',
}

export const screenColorSwatches = [
  { preset: 'paper', color: '#F1E5CF' },
  { preset: 'charcoal', color: '#36333B' },
  { preset: 'pink', color: '#F3A6CB' },
  { preset: 'lavender', color: '#C5B2EC' },
  { preset: 'sage', color: '#ABCDA7' },
  { preset: 'sky', color: '#9CCEEB' },
  { preset: 'butter', color: '#F7D77A' },
] satisfies ReadonlyArray<{ readonly preset: SuiteThemeSettings['themePreset']; readonly color: string }>

export const customColorDefaults = { background: '#FAF8F5', accent: '#DB2777' }

const luminance = (hex: string): number => {
  const linear = (index: number) => {
    const channel = Number.parseInt(Str.slice(index, index + 2)(hex), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5)
}

const readableInk = (hex: string) => {
  const light = luminance(hex)
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? '#000000' : '#FFFFFF'
}

export const customPalette = (settings: Pick<SuiteThemeSettings, 'customBgHex' | 'customAccentHex'>) => {
  const canvas = settings.customBgHex ?? customColorDefaults.background
  const accent = settings.customAccentHex ?? customColorDefaults.accent
  const ink = readableInk(canvas)
  return { canvas, accent, ink, onAccent: readableInk(accent), tint: ink === '#FFFFFF' ? '#000000' : '#FFFFFF' }
}

export const resolvePaletteTheme = ({
  theme,
  settings,
}: {
  readonly theme: EffectiveTheme
  readonly settings: Pick<SuiteThemeSettings, 'themePreset' | 'customBgHex' | 'customAccentHex'>
}): EffectiveTheme => {
  switch (settings.themePreset) {
    case 'system':
      return theme
    case 'charcoal':
      return 'dark'
    case 'custom':
      return customPalette(settings).ink === '#FFFFFF' ? 'dark' : 'light'
    default:
      return 'light'
  }
}

export const resolveTheme = ({ preference, systemDark }: ThemeState): EffectiveTheme =>
  preference === 'system' ? (systemDark ? 'dark' : 'light') : preference

export const nextThemePreference = (preference: ThemePreference): ThemePreference => {
  switch (preference) {
    case 'system':
      return 'light'
    case 'light':
      return 'dark'
    case 'dark':
      return 'system'
  }
}

export const themeColorFor: {
  (settings: SuiteThemeSettings): (theme: EffectiveTheme) => string
  (theme: EffectiveTheme, settings: SuiteThemeSettings): string
} = Fn.dual(2, (theme: EffectiveTheme, settings: SuiteThemeSettings): string => {
  switch (settings.themePreset) {
    case 'system':
      return theme === 'dark' ? paletteCanvases.charcoal : paletteCanvases.paper
    case 'custom':
      return customPalette(settings).canvas
    default:
      return paletteCanvases[settings.themePreset]
  }
})

const preferenceKey = 'garage-theme'
const paletteKey = 'garage-palette'
type LegacyKey = 'hub-theme' | 'planner-theme'
type ReadStorage = Storage['getItem']
const browserRead: ReadStorage = (key) => window.localStorage.getItem(key)
const darkMedia = () =>
  typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-color-scheme: dark)')
const storedPalette = Schema.fromJsonString(SuiteThemeSettings)

export const readThemePreference =
  (legacy: LegacyKey) =>
  (read: ReadStorage): ThemePreference => {
    try {
      const value = read(preferenceKey) ?? read(legacy)
      return Schema.is(ThemePreference)(value) ? value : 'system'
    } catch {
      return 'system'
    }
  }

export const readSuiteThemeSettings = (read: ReadStorage = browserRead): SuiteThemeSettings => {
  try {
    return Option.getOrElse(
      Schema.decodeUnknownOption(storedPalette)(read(paletteKey)),
      () => defaultSuiteThemeSettings
    )
  } catch {
    return defaultSuiteThemeSettings
  }
}

const writeBrowserStorage = (key: string, value: string) => {
  try {
    if (browserRead(key) !== value) {
      window.localStorage.setItem(key, value)
    }
  } catch {
    // Appearance still applies when storage is blocked or full.
  }
}

export const writeSuiteThemeSettings = ({ themePreset, customBgHex, customAccentHex }: SuiteThemeSettings) =>
  Option.match(Schema.encodeOption(storedPalette)({ themePreset, customBgHex, customAccentHex }), {
    onNone: () => undefined,
    onSome: (encoded) => writeBrowserStorage(paletteKey, encoded),
  })

export const initialBrowserTheme = (legacy: LegacyKey): ThemeState => ({
  preference: readThemePreference(legacy)(browserRead),
  systemDark: darkMedia()?.matches ?? false,
})

export const BrowserThemeChange = UiSchema.TaggedEnum({
  SystemChanged: { systemDark: Schema.Boolean },
  PreferenceChanged: { preference: ThemePreference },
  PaletteChanged: { settings: SuiteThemeSettings },
})

export const systemThemeSubscription =
  (legacy: LegacyKey) =>
  <Msg>(toMessage: (change: typeof BrowserThemeChange.Type) => Msg) =>
    Subscription.make(
      'garage/browser-theme',
      Stream.callback<typeof BrowserThemeChange.Type>((queue) => {
        const onChange = (event: MediaQueryListEvent) =>
          Queue.offerUnsafe(queue, BrowserThemeChange.SystemChanged({ systemDark: event.matches }))
        const onStorage = ({ key }: StorageEvent) => {
          if (key === preferenceKey || key === null) {
            Queue.offerUnsafe(
              queue,
              BrowserThemeChange.PreferenceChanged({ preference: readThemePreference(legacy)(browserRead) })
            )
          }
          if (key === paletteKey || key === null) {
            Queue.offerUnsafe(queue, BrowserThemeChange.PaletteChanged({ settings: readSuiteThemeSettings() }))
          }
        }
        return Effect.gen(function* () {
          if (typeof window === 'undefined') {
            return
          }
          const media = darkMedia()
          media?.addEventListener('change', onChange)
          window.addEventListener?.('storage', onStorage)
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              media?.removeEventListener('change', onChange)
              window.removeEventListener?.('storage', onStorage)
            })
          )
          // Catch OS or cross-tab storage changes between initial props and attaching listeners.
          if (media !== undefined) {
            Queue.offerUnsafe(queue, BrowserThemeChange.SystemChanged({ systemDark: media.matches }))
          }
          Queue.offerUnsafe(
            queue,
            BrowserThemeChange.PreferenceChanged({ preference: readThemePreference(legacy)(browserRead) })
          )
          Queue.offerUnsafe(queue, BrowserThemeChange.PaletteChanged({ settings: readSuiteThemeSettings() }))
        })
      }).pipe(Stream.map(toMessage))
    )

export const CacheSuiteTheme = Command.make(
  'garage/CacheSuiteTheme',
  { args: SuiteThemeSettings.fields, mode: 'queue' },
  (settings) => Effect.sync(() => writeSuiteThemeSettings(settings))
)

export const ApplyTheme = Command.make(
  'garage/ApplyTheme',
  {
    args: {
      state: ThemeState,
      settings: SuiteThemeSettings,
      save: Schema.Boolean,
      cache: Schema.optionalKey(Schema.Boolean),
    },
    mode: 'queue',
  },
  ({ state, settings, save, cache }) =>
    Effect.sync(() => {
      const theme = resolvePaletteTheme({ theme: resolveTheme(state), settings })
      if (typeof document !== 'undefined') {
        const root = document.documentElement
        root.dataset.theme = theme
        root.dataset.palette = settings.themePreset
        root.style.colorScheme = theme
        if (settings.themePreset === 'custom') {
          const custom = customPalette(settings)
          root.style.setProperty('--garage-custom-bg', custom.canvas)
          root.style.setProperty('--garage-custom-accent', custom.accent)
          root.style.setProperty('--garage-custom-ink', custom.ink)
          root.style.setProperty('--garage-custom-on-accent', custom.onAccent)
          root.style.setProperty('--garage-custom-tint', custom.tint)
        }
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColorFor(theme, settings))
      }
      if (save) {
        writeBrowserStorage(preferenceKey, state.preference)
      }
      if (cache === true) {
        writeSuiteThemeSettings(settings)
      }
    })
)
