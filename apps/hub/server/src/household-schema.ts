import { defaultSuiteThemeSettings, SuiteThemeSettings } from '@garage/theme/contracts'
import * as Schema from 'effect/Schema'

export const MemberColorToken = Schema.Literals(['blue', 'green', 'terracotta', 'ochre', 'plum'])

export const MemberWrite = Schema.Struct({
  id: Schema.optionalKey(Schema.NonEmptyString),
  displayName: Schema.NonEmptyString,
  colorToken: MemberColorToken,
})

export const HubSettings = Schema.Struct({
  hubTitle: Schema.NonEmptyString,
  clockFormat: Schema.Literals(['12h', '24h']),
  defaultEink: Schema.Boolean,
  showPinnedNote: Schema.Boolean,
  showRemindersOnBoard: Schema.Boolean,
  timezone: Schema.NonEmptyString,
  ...SuiteThemeSettings.fields,
})
export type HubSettings = typeof HubSettings.Type

export const defaultHubSettings: HubSettings = {
  hubTitle: 'Hub',
  clockFormat: '12h',
  defaultEink: false,
  showPinnedNote: true,
  showRemindersOnBoard: true,
  timezone: 'local',
  ...defaultSuiteThemeSettings,
}
