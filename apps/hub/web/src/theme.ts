import { Command, Subscription, UiSchema } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import { ThemePreset } from './rpc.js'
import type { HubSettings } from './rpc.js'

export const ThemePreference = Schema.Literals(['system', 'light', 'dark'])
export const EffectiveTheme = Schema.Literals(['light', 'dark'])
export const ThemeState = Schema.Struct({ preference: ThemePreference, systemDark: Schema.Boolean })
export const ThemeEvents = UiSchema.TaggedEnum({ PreferenceChanged: { preference: ThemePreference } })

type ThemePreference = typeof ThemePreference.Type
type EffectiveTheme = typeof EffectiveTheme.Type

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
] satisfies ReadonlyArray<{ readonly preset: HubSettings['themePreset']; readonly color: string }>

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

export const customPalette = (settings: Pick<HubSettings, 'customBgHex' | 'customAccentHex'>) => {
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
  readonly settings: Pick<HubSettings, 'themePreset' | 'customBgHex' | 'customAccentHex'>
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

const storageKey = 'hub-theme'
const darkMedia = () =>
  typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-color-scheme: dark)')

export const readThemePreference = (read: (key: string) => string): ThemePreference => {
  try {
    const value = read(storageKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

export const initialBrowserTheme = (): typeof ThemeState.Type => ({
  preference: readThemePreference((key) => window.localStorage.getItem(key) ?? ''),
  systemDark: darkMedia()?.matches ?? false,
})

export const resolveTheme = ({ preference, systemDark }: typeof ThemeState.Type): EffectiveTheme =>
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

export const systemThemeSubscription = <Msg>(toMessage: (systemDark: boolean) => Msg) =>
  Subscription.make(
    'hub/system-theme',
    Stream.callback<boolean>((queue) =>
      Effect.gen(function* () {
        const media = darkMedia()
        if (media === undefined) {
          return
        }
        const onChange = (event: MediaQueryListEvent) => {
          Queue.offerUnsafe(queue, event.matches)
        }
        media.addEventListener('change', onChange)
        yield* Effect.addFinalizer(() => Effect.sync(() => media.removeEventListener('change', onChange)))
        // Catch an OS change between initial props and attaching the listener.
        Queue.offerUnsafe(queue, media.matches)
      })
    ).pipe(Stream.map(toMessage))
  )

export const ApplyTheme = Command.make(
  'hub/ApplyTheme',
  {
    args: {
      theme: EffectiveTheme,
      palette: ThemePreset,
      customBgHex: Schema.NullOr(Schema.String),
      customAccentHex: Schema.NullOr(Schema.String),
      save: Schema.optionalKey(ThemePreference),
    },
    mode: 'queue',
  },
  ({ theme, palette, customBgHex, customAccentHex, save }) =>
    Effect.sync(() => {
      if (typeof document !== 'undefined') {
        const root = document.documentElement
        root.dataset.theme = theme
        root.dataset.palette = palette
        root.style.colorScheme = theme
        const canvas = theme === 'dark' ? paletteCanvases.charcoal : paletteCanvases.paper
        let themeColor = palette === 'system' || palette === 'custom' ? canvas : paletteCanvases[palette]
        if (palette === 'custom') {
          const custom = customPalette({ customBgHex, customAccentHex })
          themeColor = custom.canvas
          root.style.setProperty('--custom-canvas', custom.canvas)
          root.style.setProperty('--custom-ink', custom.ink)
          root.style.setProperty('--custom-tint', custom.tint)
          root.style.setProperty('--custom-accent', custom.accent)
          root.style.setProperty('--custom-on-accent', custom.onAccent)
        }
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor)
      }
      if (save !== undefined && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, save)
        } catch {
          // The in-memory choice still applies if storage is blocked or full.
        }
      }
    })
)

export const inkPalette = ({ theme, eink }: { readonly theme: EffectiveTheme; readonly eink: boolean }) => {
  if (eink) {
    return { background: '#FFFFFF', guideColor: '#FFFFFF', inkColor: '#000000', strokeWidth: 3.2, showGuides: false }
  }
  return theme === 'dark'
    ? { background: '#1A1A1E', guideColor: '#2C2C33', inkColor: '#F4F2EE', strokeWidth: 2.6, showGuides: true }
    : { background: '#FFFDF9', guideColor: '#EDE7DC', inkColor: '#18181B', strokeWidth: 2.6, showGuides: true }
}
