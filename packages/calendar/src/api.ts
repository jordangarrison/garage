import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint'
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup'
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

export const CalendarApiGroup = HttpApiGroup.make('calendar')
  .add(
    HttpApiEndpoint.get('listEvents', '/events', {
      query: EventRange,
      success: ListEventsResponse,
      error: [CalendarRepoError, CalendarValidationError],
    }),
    HttpApiEndpoint.get('getEvent', '/events/:id', {
      params: EventIdParams,
      success: CalendarEvent,
      error: [CalendarNotFoundError, CalendarRepoError],
    }),
    HttpApiEndpoint.post('createEvent', '/events', {
      payload: CalendarEventWrite,
      success: CalendarEvent.annotate({ httpApiStatus: 201 }),
      error: [CalendarRepoError, CalendarValidationError],
    }),
    HttpApiEndpoint.put('updateEvent', '/events/:id', {
      params: EventIdParams,
      payload: CalendarEventWrite,
      success: CalendarEvent,
      error: [CalendarNotFoundError, CalendarReadOnlyError, CalendarRepoError, CalendarValidationError],
    }),
    HttpApiEndpoint.delete('deleteEvent', '/events/:id', {
      params: EventIdParams,
      error: [CalendarNotFoundError, CalendarReadOnlyError, CalendarRepoError],
    }),
    HttpApiEndpoint.get('getDayNote', '/day-notes/:dateIso', {
      params: DayNoteParams,
      success: Schema.NullOr(DayNote),
      error: [CalendarRepoError, CalendarValidationError],
    }),
    HttpApiEndpoint.put('upsertDayNote', '/day-notes/:dateIso', {
      params: DayNoteParams,
      payload: DayNoteWrite,
      success: DayNote,
      error: [CalendarRepoError, CalendarValidationError],
    }),
    HttpApiEndpoint.get('listSources', '/sources', { success: ListSourcesResponse, error: CalendarRepoError }),
    HttpApiEndpoint.post('triggerSync', '/sync', {
      success: TriggerSyncResponse,
      error: [CalendarRepoError, CalendarSyncError],
    })
  )
  .prefix('/api/calendar')
