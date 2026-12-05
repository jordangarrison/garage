import { CalendarMember, CalendarRpcGroup } from '@garage/calendar'
import { ChecklistRpcGroup } from '@garage/checklists'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

import { HouseholdNotFoundError, HouseholdRepoError, HouseholdValidationError } from './errors.js'

// Hub metadata is mirrored from the server; do not import another app's code.
export const MemberColorToken = Schema.Literals(['blue', 'green', 'terracotta', 'ochre', 'plum'])

export const MemberWrite = Schema.Struct({
  id: Schema.optionalKey(Schema.NonEmptyString),
  displayName: Schema.NonEmptyString,
  colorToken: MemberColorToken,
})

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

const ExternalFeedItem = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Schema.NonEmptyString,
  url: Schema.optionalKey(Schema.NonEmptyString),
})

export const HubBootstrap = Schema.Struct({
  members: Schema.Array(CalendarMember),
  settings: HubSettings,
  demoMode: Schema.Boolean,
  googleOAuthConfigured: Schema.Boolean,
  feeds: Schema.Array(ExternalFeedItem),
})

export const HubChangeEvent = Schema.Struct({
  scope: Schema.Literals(['calendar', 'dayNote', 'checklists', 'household']),
  atMs: Schema.Int,
})

const HubMetaRpcGroup = RpcGroup.make(
  Rpc.make('hub.bootstrap', { success: HubBootstrap, error: HouseholdRepoError }),
  Rpc.make('hub.saveMember', {
    payload: MemberWrite,
    success: CalendarMember,
    error: Schema.Union([HouseholdRepoError, HouseholdValidationError]),
  }),
  Rpc.make('hub.deleteMember', {
    payload: Schema.Struct({ id: Schema.NonEmptyString }),
    success: Schema.Void,
    error: Schema.Union([HouseholdNotFoundError, HouseholdRepoError]),
  }),
  Rpc.make('hub.updateSettings', {
    payload: HubSettings,
    success: HubSettings,
    error: Schema.Union([HouseholdRepoError, HouseholdValidationError]),
  }),
  Rpc.make('hub.subscribeUpdates', { success: HubChangeEvent, stream: true })
)

export const HubRpcGroup = CalendarRpcGroup.merge(ChecklistRpcGroup).merge(HubMetaRpcGroup)
