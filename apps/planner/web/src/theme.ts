import { Command, Subscription } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

export const ThemePreference = Schema.Literals(['system', 'light', 'dark'])
export type ThemePreference = typeof ThemePreference.Type
export const ThemeState = Schema.Struct({ preference: ThemePreference, systemDark: Schema.Boolean })
export type ThemeState = typeof ThemeState.Type

const storageKey = 'planner-theme'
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

export const initialBrowserTheme = (): ThemeState => ({
  preference: readThemePreference((key) => window.localStorage.getItem(key) ?? ''),
  systemDark: darkMedia()?.matches ?? false,
})

export const themePresentation = {
  system: { label: 'System', glyph: '◐', next: 'light' },
  light: { label: 'Light', glyph: '☀', next: 'dark' },
  dark: { label: 'Dark', glyph: '☾', next: 'system' },
} satisfies Record<ThemePreference, { readonly label: string; readonly glyph: string; readonly next: ThemePreference }>

export const resolveTheme = ({ preference, systemDark }: ThemeState) =>
  preference === 'system' ? (systemDark ? 'dark' : 'light') : preference

export const systemTheme = <Msg>(changed: (systemDark: boolean) => Msg) =>
  Subscription.make(
    'planner/system-theme',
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
        Queue.offerUnsafe(queue, media.matches)
      })
    ).pipe(Stream.map(changed))
  )

export const ApplyTheme = Command.make(
  'planner/ApplyTheme',
  {
    args: { state: ThemeState, save: Schema.Boolean },
    mode: 'queue',
  },
  ({ state, save }) =>
    Effect.sync(() => {
      if (typeof document === 'undefined') {
        return
      }
      const theme = resolveTheme(state)
      document.documentElement.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', theme === 'dark' ? '#17170f' : '#f9f7f0')
      if (save) {
        try {
          window.localStorage.setItem(storageKey, state.preference)
        } catch {
          /* The in-memory choice still applies. */
        }
      }
    })
)
