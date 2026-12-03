import type { CalendarMember, CalendarSourceSummary } from '@garage/calendar'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { MemberWrite } from './rpc.js'
import type { MemberColorToken } from './rpc.js'
import { memberColorForToken } from './view-helpers.js'

export const MemberDraft = Schema.Struct({ ...MemberWrite.fields, displayName: Schema.String })

export const memberColorLabels = {
  blue: 'Slate blue',
  green: 'Sage green',
  terracotta: 'Terracotta',
  ochre: 'Ochre',
  plum: 'Plum',
} satisfies Record<typeof MemberColorToken.Type, string>

export const memberDraft = (member?: CalendarMember): typeof MemberDraft.Type => {
  if (member === undefined) {
    return { displayName: '', colorToken: 'blue' }
  }
  return { id: member.id, displayName: member.displayName, colorToken: memberColorForToken(member.colorToken) }
}

export const buildMemberWrite = (draft: typeof MemberDraft.Type): Option.Option<typeof MemberWrite.Type> => {
  const displayName = Str.trim(draft.displayName)
  return Str.isNonEmpty(displayName) ? Option.some({ ...draft, displayName }) : Option.none()
}

export const calendarSourceStatus = (source: CalendarSourceSummary): string => {
  if (!source.isActive) {
    return 'Paused'
  }
  if (source.provider === 'local') {
    return 'On this Hub'
  }
  return source.lastSyncAt === null ? 'Not synced yet' : 'Synced'
}
