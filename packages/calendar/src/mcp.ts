import * as McpServer from 'effect/ai/McpServer'
import * as Tool from 'effect/ai/Tool'
import * as Toolkit from 'effect/ai/Toolkit'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import {
  CalendarNotFoundError,
  CalendarReadOnlyError,
  CalendarRepoError,
  CalendarSyncError,
  CalendarValidationError,
} from './errors.js'
import { prepareCalendarSync } from './google.js'
import { prepareCalendarOperations } from './operations.js'
import { CalendarRepo } from './repo.js'
import {
  CalendarEvent,
  CalendarEventUpdate,
  CalendarEventWrite,
  DayNote,
  DayNoteParams,
  DayNoteWrite,
  EventIdParams,
  EventRange,
  ListEventsResponse,
  ListSourcesResponse,
  TriggerSyncResponse,
} from './schema.js'

const validationFailure = Schema.Union([CalendarRepoError, CalendarValidationError])
const eventWriteFailure = Schema.Union([
  CalendarNotFoundError,
  CalendarReadOnlyError,
  CalendarRepoError,
  CalendarSyncError,
  CalendarValidationError,
])

export const CalendarToolkit = Toolkit.make(
  Tool.make('list_events', {
    description: 'List calendar events that overlap a range in epoch milliseconds. The end is exclusive.',
    parameters: EventRange,
    success: ListEventsResponse,
    failure: validationFailure,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true),
  Tool.make('create_event', {
    description: 'Create a calendar event. Omit sourceId to use the local calendar.',
    parameters: CalendarEventWrite,
    success: CalendarEvent,
    failure: eventWriteFailure,
  })
    .annotate(Tool.Strict, true)
    .annotate(Tool.Destructive, false),
  Tool.make('update_event', {
    description: 'Update a calendar event by ID. Supply all event fields, not just the fields that changed.',
    parameters: Schema.Struct({ id: EventIdParams.fields.id, event: CalendarEventUpdate }),
    success: CalendarEvent,
    failure: eventWriteFailure,
  }).annotate(Tool.Strict, true),
  Tool.make('delete_event', {
    description: 'Delete a calendar event by ID from its source.',
    parameters: EventIdParams,
    success: Schema.Struct({ deleted: Schema.Literal(true), id: EventIdParams.fields.id }),
    failure: eventWriteFailure,
  })
    .annotate(Tool.Strict, true)
    .annotate(Tool.Destructive, true),
  Tool.make('list_calendar_sources', {
    description: 'List calendar sources with their display information and sync status.',
    success: ListSourcesResponse,
    failure: CalendarRepoError,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true),
  Tool.make('trigger_calendar_sync', {
    description: 'Pull changes from active Google Calendar sources into Hub.',
    success: TriggerSyncResponse,
    failure: Schema.Union([CalendarRepoError, CalendarSyncError]),
  }).annotate(Tool.Strict, true),
  Tool.make('get_day_note', {
    description: 'Get the note for a YYYY-MM-DD date, or null if no note exists.',
    parameters: DayNoteParams,
    success: Schema.NullOr(DayNote),
    failure: validationFailure,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true),
  Tool.make('set_day_note_text', {
    description: 'Set the typed note for a YYYY-MM-DD date without changing its ink strokes.',
    parameters: Schema.Struct({ dateIso: DayNoteParams.fields.dateIso, text: DayNoteWrite.fields.text }),
    success: DayNote,
    failure: validationFailure,
  }).annotate(Tool.Strict, true)
)

export const calendarMcpTools = ({
  onChange = () => Effect.void,
}: { onChange?: (scope: 'calendar' | 'dayNote') => Effect.Effect<void> } = {}) => {
  const calendarChanged = () => onChange('calendar')
  const handlers = CalendarToolkit.toLayer(
    Effect.gen(function* () {
      const repo = yield* CalendarRepo
      const sync = yield* prepareCalendarSync
      const { createEvent, updateEvent, deleteEvent, listSources } = yield* prepareCalendarOperations

      return {
        list_events: repo.listEvents,
        create_event: (event) => createEvent(event).pipe(Effect.tap(calendarChanged)),
        update_event: ({ id, event }) => updateEvent(id, event).pipe(Effect.tap(calendarChanged)),
        delete_event: ({ id }) => deleteEvent(id).pipe(Effect.tap(calendarChanged), Effect.as({ deleted: true, id })),
        list_calendar_sources: listSources,
        trigger_calendar_sync: () => sync().pipe(Effect.tap(calendarChanged)),
        get_day_note: ({ dateIso }) => repo.getDayNote(dateIso).pipe(Effect.map(Option.getOrNull)),
        set_day_note_text: ({ dateIso, text }) =>
          repo.setDayNoteText(dateIso, text).pipe(Effect.tap(() => onChange('dayNote'))),
      }
    })
  )
  return McpServer.toolkit(CalendarToolkit).pipe(Layer.provide(handlers))
}
