import * as DateTime from 'effect/DateTime'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

const Id = Schema.NonEmptyString
const EpochMillis = Schema.Int.check(
  Schema.isBetween({ minimum: -8_640_000_000_000_000, maximum: 8_640_000_000_000_000 })
)
const MillisPerDay = 86_400_000

export const DateIso = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
  Schema.makeFilter((input) => {
    const date = DateTime.make(input)
    return Option.isSome(date) && DateTime.formatIsoDateUtc(date.value) === input
      ? undefined
      : 'Expected a valid calendar date'
  })
)

export const CalendarMember = Schema.Struct({
  id: Id,
  displayName: Schema.NonEmptyString,
  colorToken: Schema.NonEmptyString,
})
export type CalendarMember = typeof CalendarMember.Type

const sourceSummaryFields = {
  id: Id,
  name: Schema.NonEmptyString,
  provider: Schema.Literals(['local', 'google']),
  colorToken: Schema.NonEmptyString,
  lastSyncAt: Schema.NullOr(EpochMillis),
  isActive: Schema.Boolean,
  ownerMemberId: Schema.NullOr(Id),
}
export const CalendarSourceSummary = Schema.Struct(sourceSummaryFields)
export type CalendarSourceSummary = typeof CalendarSourceSummary.Type
export const CalendarSource = Schema.Struct({
  ...sourceSummaryFields,
  externalCalendarId: Schema.NullOr(Id),
  syncToken: Schema.NullOr(Id),
})
export type CalendarSource = typeof CalendarSource.Type

const eventFields = {
  title: Schema.NonEmptyString,
  description: Schema.String,
  location: Schema.String,
  startAtMs: EpochMillis,
  endAtMs: EpochMillis,
  allDay: Schema.Boolean,
  memberIds: Schema.UniqueArray(Id),
}

const checkEventTimes = Schema.makeFilter(
  (event: { readonly startAtMs: number; readonly endAtMs: number; readonly allDay: boolean }) => {
    if (event.endAtMs <= event.startAtMs) {
      return { path: ['endAtMs'], issue: 'The end must be after the start' }
    }
    if (event.allDay && (event.startAtMs % MillisPerDay !== 0 || event.endAtMs % MillisPerDay !== 0)) {
      return 'All-day events must start and end at UTC midnight'
    }
    return undefined
  }
)

export const CalendarEventWrite = Schema.Struct({ ...eventFields, sourceId: Schema.optionalKey(Id) }).check(
  checkEventTimes
)
export type CalendarEventWrite = typeof CalendarEventWrite.Type
export const CalendarEventUpdate = CalendarEventWrite.mapFields((fields) => ({
  ...fields,
  applyMembersToSeries: Schema.optionalKey(Schema.Boolean),
})).check(checkEventTimes)
export type CalendarEventUpdate = typeof CalendarEventUpdate.Type
export const CalendarEvent = Schema.Struct({
  id: Id,
  sourceId: Id,
  externalId: Schema.NullOr(Id),
  recurringEventId: Schema.NullOr(Id),
  ...eventFields,
}).check(checkEventTimes)
export type CalendarEvent = typeof CalendarEvent.Type

export const InkPoint = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
export const InkStroke = Schema.NonEmptyArray(InkPoint).check(Schema.isMaxLength(4096))
export const InkColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u))
export const InkStrokeColors = InkColor.pipe(Schema.NullOr, Schema.Array, Schema.check(Schema.isMaxLength(256)))
const noteFields = {
  text: Schema.String.check(Schema.isMaxLength(65_536)),
  strokes: Schema.Array(InkStroke).check(Schema.isMaxLength(256)),
  // Same indices as strokes; null and missing entries use the viewer's default ink.
  strokeColors: Schema.optionalKey(InkStrokeColors),
}
export const DayNoteWrite = Schema.Struct(noteFields)
export type DayNoteWrite = typeof DayNoteWrite.Type
export const DayNote = Schema.Struct({ dateIso: DateIso, ...noteFields, updatedAtMs: EpochMillis })
export type DayNote = typeof DayNote.Type

export const EventRange = Schema.Struct({ startAtMs: EpochMillis, endAtMs: EpochMillis }).check(
  Schema.makeFilter(({ startAtMs, endAtMs }) => startAtMs < endAtMs || 'The end must be after the start')
)
export type EventRange = typeof EventRange.Type
export const EventIdParams = Schema.Struct({ id: Id })
export const SourceIdParams = Schema.Struct({ id: Id })
export const UpdateSource = Schema.Struct({
  id: Id,
  isActive: Schema.Boolean,
  ownerMemberId: Schema.NullOr(Id),
  colorToken: Schema.optionalKey(Schema.NonEmptyString),
  name: Schema.optionalKey(Schema.NonEmptyString),
})
export type UpdateSource = typeof UpdateSource.Type
export const DayNoteParams = Schema.Struct({ dateIso: DateIso })
export const DayNoteRange = Schema.Struct({ startDateIso: DateIso, endDateIso: DateIso }).check(
  Schema.makeFilter(
    ({ startDateIso, endDateIso }) => startDateIso <= endDateIso || 'The end must not precede the start'
  )
)
export type DayNoteRange = typeof DayNoteRange.Type
export const ListDayNotesResponse = Schema.Array(DayNote)
export const ListEventsResponse = Schema.Array(CalendarEvent)
export const ListSourcesResponse = Schema.Array(CalendarSourceSummary)
export const TriggerSyncResponse = Schema.Struct({ syncedSources: Schema.Natural, skippedSources: Schema.Natural })
export type TriggerSyncResponse = typeof TriggerSyncResponse.Type
