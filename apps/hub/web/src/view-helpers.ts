import type { CalendarEvent, CalendarMember, TriggerSyncResponse } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

export interface MemberAccent {
  readonly dotHex: string
  readonly badgeBg: string
  readonly badgeText: string
  readonly borderHex: string
}

const TERRACOTTA: MemberAccent = {
  dotHex: '#C25E3E',
  badgeBg: '#FDF0EB',
  badgeText: '#8C3B22',
  borderHex: '#E9C5B7',
}

const SAGE: MemberAccent = {
  dotHex: '#4D7C5D',
  badgeBg: '#EDF5F0',
  badgeText: '#2F573D',
  borderHex: '#C1DAC9',
}

const SLATE: MemberAccent = {
  dotHex: '#47627E',
  badgeBg: '#EDF2F7',
  badgeText: '#2B425B',
  borderHex: '#C2D2E1',
}

const OCHRE: MemberAccent = {
  dotHex: '#A67C2E',
  badgeBg: '#FBF5E8',
  badgeText: '#6F4F14',
  borderHex: '#E5D3A8',
}

const PLUM: MemberAccent = {
  dotHex: '#7B5172',
  badgeBg: '#F6EFF5',
  badgeText: '#55324D',
  borderHex: '#D8C2D4',
}

const PALETTE: ReadonlyArray<MemberAccent> = [SLATE, SAGE, TERRACOTTA, OCHRE, PLUM]

export const memberAccentForToken = (colorToken: string): MemberAccent => {
  const normalized = Str.toLowerCase(Str.trim(colorToken))
  if (normalized === 'terracotta' || normalized === 'red' || normalized === 'orange' || normalized === 'coral') {
    return TERRACOTTA
  }
  if (normalized === 'sage' || normalized === 'green' || normalized === 'emerald' || normalized === 'teal') {
    return SAGE
  }
  if (normalized === 'slate' || normalized === 'blue' || normalized === 'indigo' || normalized === 'sky') {
    return SLATE
  }
  if (normalized === 'ochre' || normalized === 'amber' || normalized === 'yellow' || normalized === 'gold') {
    return OCHRE
  }
  if (normalized === 'plum' || normalized === 'purple' || normalized === 'violet' || normalized === 'pink') {
    return PLUM
  }
  const index = Str.length(normalized) % Arr.length(PALETTE)
  return Option.getOrElse(Arr.get(PALETTE, index), () => SLATE)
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
}): MemberAccent =>
  Arr.head(resolveEventMembers(input)).pipe(
    Option.map((member) => memberAccentForToken(member.colorToken)),
    Option.getOrElse(() => SLATE)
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
