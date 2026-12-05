import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { prepareCalendarSync } from './google.js'
import { prepareCalendarOperations } from './operations.js'
import { CalendarRepo } from './repo.js'
import { CalendarRpcGroup } from './rpc.js'

export const calendarRpcHandlersLayer = (onChange: (scope: 'calendar' | 'dayNote') => Effect.Effect<void>) => {
  const calendarChanged = () => onChange('calendar')
  return CalendarRpcGroup.toLayer(
    Effect.gen(function* () {
      const repo = yield* CalendarRepo
      const sync = yield* prepareCalendarSync
      const { createEvent, updateEvent, deleteEvent, listSources } = yield* prepareCalendarOperations

      return {
        'calendar.listEvents': repo.listEvents,
        'calendar.getEvent': ({ id }) => repo.getEvent(id),
        'calendar.createEvent': (event) => createEvent(event).pipe(Effect.tap(calendarChanged)),
        'calendar.updateEvent': ({ id, event }) => updateEvent(id, event).pipe(Effect.tap(calendarChanged)),
        'calendar.deleteEvent': ({ id }) => deleteEvent(id).pipe(Effect.tap(calendarChanged)),
        'calendar.listDayNotes': repo.listDayNotes,
        'calendar.getDayNote': ({ dateIso }) => repo.getDayNote(dateIso).pipe(Effect.map(Option.getOrNull)),
        'calendar.upsertDayNote': ({ dateIso, note }) =>
          repo.upsertDayNote(dateIso, note).pipe(Effect.tap(() => onChange('dayNote'))),
        'calendar.listSources': listSources,
        'calendar.updateSource': (source) =>
          repo.withGoogleOperation(repo.updateSource(source)).pipe(Effect.tap(calendarChanged)),
        'calendar.disconnectSource': ({ id }) =>
          repo.withGoogleOperation(repo.disconnectSource(id)).pipe(Effect.tap(calendarChanged)),
        'calendar.triggerSync': () => sync().pipe(Effect.tap(calendarChanged)),
      }
    })
  )
}
