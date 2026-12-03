import type { CalendarEvent, CalendarMember, TriggerSyncResponse } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import type { MemberColorToken } from './rpc.js'

type MemberColor = typeof MemberColorToken.Type

const palette: ReadonlyArray<MemberColor> = ['blue', 'green', 'terracotta', 'ochre', 'plum']

export const memberColorForToken = (colorToken: string): MemberColor => {
  const normalized = Str.toLowerCase(Str.trim(colorToken))
  if (normalized === 'terracotta' || normalized === 'red' || normalized === 'orange' || normalized === 'coral') {
    return 'terracotta'
  }
  if (normalized === 'sage' || normalized === 'green' || normalized === 'emerald' || normalized === 'teal') {
    return 'green'
  }
  if (normalized === 'slate' || normalized === 'blue' || normalized === 'indigo' || normalized === 'sky') {
    return 'blue'
  }
  if (normalized === 'ochre' || normalized === 'amber' || normalized === 'yellow' || normalized === 'gold') {
    return 'ochre'
  }
  if (normalized === 'plum' || normalized === 'purple' || normalized === 'violet' || normalized === 'pink') {
    return 'plum'
  }
  const index = Str.length(normalized) % Arr.length(palette)
  return Option.getOrElse(Arr.get(palette, index), () => 'blue')
}

export const memberAccentForToken = (colorToken: string) => {
  const pigment = `--hub-${memberColorForToken(colorToken)}`
  return {
    dot: `var(${pigment}-dot)`,
    background: `var(${pigment}-surface)`,
    foreground: `var(${pigment}-ink)`,
    border: `var(${pigment}-rule)`,
  }
}

export const filterEventsByMembers = (input: {
  readonly events: ReadonlyArray<CalendarEvent>
  readonly selectedMemberIds: ReadonlyArray<string>
}): ReadonlyArray<CalendarEvent> => {
  if (Arr.length(input.selectedMemberIds) === 0) {
    return input.events
  }
  return Arr.filter(
    input.events,
    (event) =>
      Arr.length(event.memberIds) === 0 ||
      Arr.some(event.memberIds, (memberId) => Arr.contains(input.selectedMemberIds, memberId))
  )
}

export const toggleStringInList = (input: {
  readonly items: ReadonlyArray<string>
  readonly target: string
}): ReadonlyArray<string> =>
  Arr.contains(input.items, input.target)
    ? Arr.filter(input.items, (item) => item !== input.target)
    : Arr.append(input.items, input.target)

export const resolveEventMembers = (input: {
  readonly event: CalendarEvent
  readonly members: ReadonlyArray<CalendarMember>
}): ReadonlyArray<CalendarMember> =>
  Arr.filter(input.members, (member) => Arr.contains(input.event.memberIds, member.id))

export const primaryAccentForEvent = (input: {
  readonly event: CalendarEvent
  readonly members: ReadonlyArray<CalendarMember>
}) =>
  Arr.head(resolveEventMembers(input)).pipe(
    Option.map((member) => memberAccentForToken(member.colorToken)),
    Option.getOrElse(() => memberAccentForToken('blue'))
  )

export const syncSummary = ({ syncedSources, skippedSources }: TriggerSyncResponse): string =>
  `Synced ${String(syncedSources)} ${syncedSources === 1 ? 'source' : 'sources'}${
    skippedSources > 0 ? ` (${String(skippedSources)} skipped)` : ''
  }`

export const memberInitials = (displayName: string): string => {
  const words = Arr.filter(Str.split(' ')(Str.trim(displayName)), Str.isNonEmpty)
  const letters = Arr.map(Arr.take(words, 2), (word) => Str.toUpperCase(Str.slice(0, 1)(word)))
  const joined = Arr.join(letters, '')
  return Str.isNonEmpty(joined) ? joined : '?'
}
