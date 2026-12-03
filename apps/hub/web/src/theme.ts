import { Command, Subscription, UiSchema } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

export const ThemePreference = Schema.Literals(['system', 'light', 'dark'])
export const EffectiveTheme = Schema.Literals(['light', 'dark'])
export const ThemeState = Schema.Struct({ preference: ThemePreference, systemDark: Schema.Boolean })
export const ThemeEvents = UiSchema.TaggedEnum({ PreferenceChanged: { preference: ThemePreference } })

type ThemePreference = typeof ThemePreference.Type
type EffectiveTheme = typeof EffectiveTheme.Type

export const themeLabels = { system: 'System', light: 'Light', dark: 'Dark' }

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
  { args: { theme: EffectiveTheme, save: Schema.optionalKey(ThemePreference) }, mode: 'queue' },
  ({ theme, save }) =>
    Effect.sync(() => {
      if (typeof document !== 'undefined') {
        const root = document.documentElement
        root.dataset.theme = theme
        root.style.colorScheme = theme
        document
          .querySelector('meta[name="theme-color"]')
          ?.setAttribute('content', theme === 'dark' ? '#141416' : '#FAF8F5')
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
