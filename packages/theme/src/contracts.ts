import { CalendarMember } from '@garage/calendar'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

export const ThemePreset = Schema.Literals([
  'system',
  'paper',
  'charcoal',
  'pink',
  'lavender',
  'sage',
  'sky',
  'butter',
  'custom',
])
export const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u))
export const SuiteThemeSettings = Schema.Struct({
  themePreset: ThemePreset,
  customBgHex: Schema.NullOr(HexColor),
  customAccentHex: Schema.NullOr(HexColor),
})
export type SuiteThemeSettings = typeof SuiteThemeSettings.Type
export const defaultSuiteThemeSettings: SuiteThemeSettings = {
  themePreset: 'system',
  customBgHex: null,
  customAccentHex: null,
}

export const SuiteSettings = Schema.Struct({
  ...SuiteThemeSettings.fields,
  timezone: Schema.NonEmptyString,
  members: Schema.Array(CalendarMember),
})
export const SuiteSettingsRpcGroup = RpcGroup.make(
  Rpc.make('garage.suiteSettings', { success: SuiteSettings, error: Schema.String })
)
// Planner can run without Hub. Absence lets the web app retain its cached palette.
export const PlannerSuiteSettingsRpcGroup = RpcGroup.make(
  Rpc.make('planner.suiteSettings', { success: Schema.Option(SuiteSettings) })
)
