import * as Schema from 'effect/Schema'

export const MemberColorToken = Schema.Literals(['blue', 'green', 'terracotta', 'ochre', 'plum'])

export const MemberWrite = Schema.Struct({
  id: Schema.optionalKey(Schema.NonEmptyString),
  displayName: Schema.NonEmptyString,
  colorToken: MemberColorToken,
})

const ThemePreset = Schema.Literals([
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
const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u))

export const HubSettings = Schema.Struct({
  hubTitle: Schema.NonEmptyString,
  clockFormat: Schema.Literals(['12h', '24h']),
  defaultEink: Schema.Boolean,
  showPinnedNote: Schema.Boolean,
  showRemindersOnBoard: Schema.Boolean,
  timezone: Schema.NonEmptyString,
  themePreset: ThemePreset,
  customBgHex: Schema.NullOr(HexColor),
  customAccentHex: Schema.NullOr(HexColor),
})
export type HubSettings = typeof HubSettings.Type

export const defaultHubSettings: HubSettings = {
  hubTitle: 'Hub',
  clockFormat: '12h',
  defaultEink: false,
  showPinnedNote: true,
  showRemindersOnBoard: true,
  timezone: 'local',
  themePreset: 'system',
  customBgHex: null,
  customAccentHex: null,
}
