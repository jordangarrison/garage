import { CalendarMember, CalendarRpcGroup } from '@garage/calendar'
import { ChecklistRpcGroup } from '@garage/checklists'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

// Hub metadata is mirrored from the server; do not import another app's code.
const ExternalFeedItem = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Schema.NonEmptyString,
  url: Schema.optionalKey(Schema.NonEmptyString),
})

export const HubBootstrap = Schema.Struct({
  members: Schema.Array(CalendarMember),
  demoMode: Schema.Boolean,
  feeds: Schema.Array(ExternalFeedItem),
})

export const HubChangeEvent = Schema.Struct({
  scope: Schema.Literals(['calendar', 'dayNote', 'checklists']),
  atMs: Schema.Int,
})

const HubMetaRpcGroup = RpcGroup.make(
  Rpc.make('hub.bootstrap', { success: HubBootstrap }),
  Rpc.make('hub.subscribeUpdates', { success: HubChangeEvent, stream: true })
)

export const HubRpcGroup = CalendarRpcGroup.merge(ChecklistRpcGroup).merge(HubMetaRpcGroup)
