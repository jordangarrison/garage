import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { prepareCalendarSync } from './google.js'
import { CalendarRepo } from './repo.js'
import { CalendarRpcGroup } from './rpc.js'

export const calendarRpcHandlersLayer = (onChange: (scope: 'calendar' | 'dayNote') => Effect.Effect<void>) => {
  const calendarChanged = () => onChange('calendar')
  return CalendarRpcGroup.toLayer(
    Effect.gen(function* () {
      const repo = yield* CalendarRepo
      const sync = yield* prepareCalendarSync
      return {
        'calendar.listEvents': repo.listEvents,
        'calendar.getEvent': ({ id }) => repo.getEvent(id),
        'calendar.createEvent': (event) => repo.createEvent(event).pipe(Effect.tap(calendarChanged)),
        'calendar.updateEvent': ({ id, event }) => repo.updateEvent(id, event).pipe(Effect.tap(calendarChanged)),
        'calendar.deleteEvent': ({ id }) => repo.deleteEvent(id).pipe(Effect.tap(calendarChanged)),
        'calendar.getDayNote': ({ dateIso }) => repo.getDayNote(dateIso).pipe(Effect.map(Option.getOrNull)),
        'calendar.upsertDayNote': ({ dateIso, note }) =>
          repo.upsertDayNote(dateIso, note).pipe(Effect.tap(() => onChange('dayNote'))),
        'calendar.listSources': () =>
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
        'calendar.triggerSync': () => sync().pipe(Effect.tap(calendarChanged)),
      }
    })
  )
}
