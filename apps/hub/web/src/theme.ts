import { UiSchema } from '@effect/ui'
import { ThemePreference } from '@garage/theme'
import type { EffectiveTheme } from '@garage/theme'

export const ThemeEvents = UiSchema.TaggedEnum({ PreferenceChanged: { preference: ThemePreference } })

export const inkPalette = ({ theme, eink }: { readonly theme: EffectiveTheme; readonly eink: boolean }) => {
  if (eink) {
    return { background: '#FFFFFF', guideColor: '#FFFFFF', inkColor: '#000000', strokeWidth: 3.2, showGuides: false }
  }
  return theme === 'dark'
    ? { background: '#1A1A1E', guideColor: '#2C2C33', inkColor: '#F4F2EE', strokeWidth: 2.6, showGuides: true }
    : { background: '#FFFDF9', guideColor: '#EDE7DC', inkColor: '#18181B', strokeWidth: 2.6, showGuides: true }
}
