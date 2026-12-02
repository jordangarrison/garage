import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'
import * as Option from 'effect/Option'

import type { CalendarApiGroup } from './api.js'
import { prepareCalendarSync } from './google.js'
import { CalendarRepo } from './repo.js'

export const calendarHandlers = <const ApiId extends string>(
  api: Pick<HttpApi.HttpApi<ApiId, typeof CalendarApiGroup>, 'identifier' | 'groups' | 'annotations'>
) => {
  // Keep the caller's API ID, calendar group, and annotations without constraining its other groups.
  const calendarApi = HttpApi.make(api.identifier).add(api.groups.calendar).annotateMerge(api.annotations)
  return HttpApiBuilder.group(calendarApi, 'calendar', (handlers) =>
    Effect.gen(function* () {
      const repo = yield* CalendarRepo
      const sync = yield* prepareCalendarSync
      return handlers
        .handle('listEvents', ({ query }) => repo.listEvents(query))
        .handle('getEvent', ({ params }) => repo.getEvent(params.id))
        .handle('createEvent', ({ payload }) => repo.createEvent(payload))
        .handle('updateEvent', ({ params, payload }) => repo.updateEvent(params.id, payload))
        .handle('deleteEvent', ({ params }) => repo.deleteEvent(params.id))
        .handle('getDayNote', ({ params }) => repo.getDayNote(params.dateIso).pipe(Effect.map(Option.getOrNull)))
        .handle('upsertDayNote', ({ params, payload }) => repo.upsertDayNote(params.dateIso, payload))
        .handle('listSources', () =>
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
          )
        )
        .handle('triggerSync', () => sync())
    })
  )
}
