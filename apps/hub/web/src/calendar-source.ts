import { localSourceId } from '@garage/calendar'
import type { CalendarSourceSummary } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import { accentForToken } from './view-helpers.js'

export const localCalendarLabel = 'Local · On this Hub'
const googleCalendarSaveHint = 'Syncs to Google Calendar'
const localCalendarSaveHint = 'Saved only on this Hub'

const isGoogleSource = (source: CalendarSourceSummary): boolean => source.provider === 'google'

const isActiveGoogleSource = (source: CalendarSourceSummary): boolean => isGoogleSource(source) && source.isActive

const findSource = (
  sourceId: string,
  sources: ReadonlyArray<CalendarSourceSummary>
): Option.Option<CalendarSourceSummary> => Arr.findFirst(sources, (source) => source.id === sourceId)

export const accentForSource = (input: {
  readonly sourceId: string
  readonly sources: ReadonlyArray<CalendarSourceSummary>
}) =>
  findSource(input.sourceId, input.sources).pipe(
    Option.map((source) => source.colorToken),
    Option.getOrElse(() => 'blue'),
    accentForToken
  )

/** The calendar a new event is saved to: an explicit choice, else the first active Google calendar, else Local. */
export const resolveTargetCalendarId = (input: {
  readonly selected: Option.Option<string>
  readonly sources: ReadonlyArray<CalendarSourceSummary>
}): string =>
  Option.getOrElse(input.selected, () =>
    Arr.findFirst(input.sources, isActiveGoogleSource).pipe(
      Option.map((source) => source.id),
      Option.getOrElse(() => localSourceId)
    )
  )

export const calendarSourceOptionLabel = (source: CalendarSourceSummary): string =>
  isGoogleSource(source) ? `Google · ${source.name}` : localCalendarLabel

export const calendarSourceEditLabel = (source: CalendarSourceSummary): string =>
  isGoogleSource(source) ? `Google · ${source.name} (two-way sync)` : localCalendarLabel

export const calendarSourceSaveHint = (input: {
  readonly sourceId: string
  readonly sources: ReadonlyArray<CalendarSourceSummary>
}): string => {
  const syncsToGoogle = findSource(input.sourceId, input.sources).pipe(
    Option.map(isGoogleSource),
    Option.getOrElse(() => input.sourceId !== localSourceId)
  )
  return syncsToGoogle ? googleCalendarSaveHint : localCalendarSaveHint
}

const labelForId = (
  sourceId: string,
  sources: ReadonlyArray<CalendarSourceSummary>,
  format: (source: CalendarSourceSummary) => string
): string =>
  findSource(sourceId, sources).pipe(
    Option.map(format),
    Option.getOrElse(() => (sourceId === localSourceId ? localCalendarLabel : 'Unknown calendar'))
  )

export const calendarSourceOptionLabelForId = (input: {
  readonly sourceId: string
  readonly sources: ReadonlyArray<CalendarSourceSummary>
}): string => labelForId(input.sourceId, input.sources, calendarSourceOptionLabel)

export const calendarSourceEditLabelForId = (input: {
  readonly sourceId: string
  readonly sources: ReadonlyArray<CalendarSourceSummary>
}): string => labelForId(input.sourceId, input.sources, calendarSourceEditLabel)
