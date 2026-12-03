import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'
import * as Option from 'effect/Option'

import type { CalendarApiGroup } from './api.js'
import { prepareCalendarSync } from './google.js'
import { CalendarRepo } from './repo.js'
import { CalendarRpcGroup } from './rpc.js'
import type { CalendarEventWrite, DayNoteWrite } from './schema.js'

type OnCalendarChange = (scope: 'calendar' | 'dayNote') => Effect.Effect<void>

const makeCalendarOperations = Effect.fn('calendar.handlers.operations')(function* (onChange: OnCalendarChange) {
  const repo = yield* CalendarRepo
  const sync = yield* prepareCalendarSync
  return {
    listEvents: repo.listEvents,
    getEvent: repo.getEvent,
    createEvent: (event: CalendarEventWrite) => repo.createEvent(event).pipe(Effect.tap(() => onChange('calendar'))),
    updateEvent: (id: string, event: CalendarEventWrite) =>
      repo.updateEvent(id, event).pipe(Effect.tap(() => onChange('calendar'))),
    deleteEvent: (id: string) => repo.deleteEvent(id).pipe(Effect.tap(() => onChange('calendar'))),
    getDayNote: (dateIso: string) => repo.getDayNote(dateIso).pipe(Effect.map(Option.getOrNull)),
    upsertDayNote: (dateIso: string, note: DayNoteWrite) =>
      repo.upsertDayNote(dateIso, note).pipe(Effect.tap(() => onChange('dayNote'))),
    listSources: () =>
      repo.listSources().pipe(
        Effect.map(
          Arr.map(({ id, name, provider, lastSyncAt, isActive }) => ({
            id,
            name,
            provider,
            lastSyncAt,
            isActive,
          }))
        )
      ),
    triggerSync: () => sync().pipe(Effect.tap(() => onChange('calendar'))),
  }
})

export const calendarRpcHandlersLayer = (onChange: OnCalendarChange = () => Effect.void) =>
  CalendarRpcGroup.toLayer(
    Effect.map(makeCalendarOperations(onChange), (operations) => ({
      'calendar.listEvents': operations.listEvents,
      'calendar.getEvent': ({ id }) => operations.getEvent(id),
      'calendar.createEvent': operations.createEvent,
      'calendar.updateEvent': ({ id, event }) => operations.updateEvent(id, event),
      'calendar.deleteEvent': ({ id }) => operations.deleteEvent(id),
      'calendar.getDayNote': ({ dateIso }) => operations.getDayNote(dateIso),
      'calendar.upsertDayNote': ({ dateIso, note }) => operations.upsertDayNote(dateIso, note),
      'calendar.listSources': operations.listSources,
      'calendar.triggerSync': operations.triggerSync,
    }))
  )

export const calendarHandlersWithChange =
  (onChange: OnCalendarChange) =>
  <const ApiId extends string>(
    api: Pick<HttpApi.HttpApi<ApiId, typeof CalendarApiGroup>, 'identifier' | 'groups' | 'annotations'>
  ) => {
    // Keep the caller's API ID, calendar group, and annotations without constraining its other groups.
    const calendarApi = HttpApi.make(api.identifier).add(api.groups.calendar).annotateMerge(api.annotations)
    return HttpApiBuilder.group(calendarApi, 'calendar', (handlers) =>
      Effect.map(makeCalendarOperations(onChange), (operations) =>
        handlers
          .handle('listEvents', ({ query }) => operations.listEvents(query))
          .handle('getEvent', ({ params }) => operations.getEvent(params.id))
          .handle('createEvent', ({ payload }) => operations.createEvent(payload))
          .handle('updateEvent', ({ params, payload }) => operations.updateEvent(params.id, payload))
          .handle('deleteEvent', ({ params }) => operations.deleteEvent(params.id))
          .handle('getDayNote', ({ params }) => operations.getDayNote(params.dateIso))
          .handle('upsertDayNote', ({ params, payload }) => operations.upsertDayNote(params.dateIso, payload))
          .handle('listSources', operations.listSources)
          .handle('triggerSync', operations.triggerSync)
      )
    )
  }

export const calendarHandlers = calendarHandlersWithChange(() => Effect.void)
