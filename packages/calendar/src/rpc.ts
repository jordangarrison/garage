import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

import {
  CalendarNotFoundError,
  CalendarReadOnlyError,
  CalendarRepoError,
  CalendarSyncError,
  CalendarValidationError,
} from './errors.js'
import {
  CalendarEvent,
  CalendarEventUpdate,
  CalendarEventWrite,
  DateIso,
  DayNote,
  DayNoteParams,
  DayNoteRange,
  DayNoteWrite,
  EventIdParams,
  EventRange,
  ListDayNotesResponse,
  ListEventsResponse,
  ListSourcesResponse,
  SourceIdParams,
  TriggerSyncResponse,
  UpdateSource,
} from './schema.js'

const writeErrors = Schema.Union([CalendarRepoError, CalendarValidationError])

export const CalendarRpcGroup = RpcGroup.make(
  Rpc.make('calendar.listEvents', { payload: EventRange, success: ListEventsResponse, error: writeErrors }),
  Rpc.make('calendar.getEvent', {
    payload: EventIdParams,
    success: CalendarEvent,
    error: Schema.Union([CalendarNotFoundError, CalendarRepoError]),
  }),
  Rpc.make('calendar.createEvent', {
    payload: CalendarEventWrite,
    success: CalendarEvent,
    error: Schema.Union([CalendarNotFoundError, CalendarRepoError, CalendarSyncError, CalendarValidationError]),
  }),
  Rpc.make('calendar.updateEvent', {
    payload: Schema.Struct({ id: EventIdParams.fields.id, event: CalendarEventUpdate }),
    success: CalendarEvent,
    error: Schema.Union([
      CalendarNotFoundError,
      CalendarReadOnlyError,
      CalendarRepoError,
      CalendarSyncError,
      CalendarValidationError,
    ]),
  }),
  Rpc.make('calendar.deleteEvent', {
    payload: EventIdParams,
    success: Schema.Void,
    error: Schema.Union([CalendarNotFoundError, CalendarReadOnlyError, CalendarRepoError, CalendarSyncError]),
  }),
  Rpc.make('calendar.listDayNotes', { payload: DayNoteRange, success: ListDayNotesResponse, error: writeErrors }),
  Rpc.make('calendar.getDayNote', { payload: DayNoteParams, success: Schema.NullOr(DayNote), error: writeErrors }),
  Rpc.make('calendar.upsertDayNote', {
    payload: Schema.Struct({ dateIso: DateIso, note: DayNoteWrite }),
    success: DayNote,
    error: writeErrors,
  }),
  Rpc.make('calendar.listSources', { success: ListSourcesResponse, error: CalendarRepoError }),
  Rpc.make('calendar.updateSource', {
    payload: UpdateSource,
    success: Schema.Void,
    error: Schema.Union([CalendarNotFoundError, CalendarRepoError]),
  }),
  Rpc.make('calendar.disconnectSource', {
    payload: SourceIdParams,
    success: Schema.Void,
    error: Schema.Union([CalendarNotFoundError, CalendarRepoError]),
  }),
  Rpc.make('calendar.triggerSync', {
    success: TriggerSyncResponse,
    error: Schema.Union([CalendarRepoError, CalendarSyncError]),
  })
)
