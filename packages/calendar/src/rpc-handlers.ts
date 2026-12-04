import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { CalendarSyncError, CalendarValidationError } from './errors.js'
import { CalendarSyncProvider, prepareCalendarSync } from './google.js'
import { CalendarRepo, localSourceId } from './repo.js'
import { CalendarRpcGroup } from './rpc.js'
import type { CalendarEventWrite, CalendarSource } from './schema.js'

const unavailable = () => CalendarSyncError.make({ message: 'Google Calendar writes are unavailable' })

export const calendarRpcHandlersLayer = (onChange: (scope: 'calendar' | 'dayNote') => Effect.Effect<void>) => {
  const calendarChanged = () => onChange('calendar')
  return CalendarRpcGroup.toLayer(
    Effect.gen(function* () {
      const repo = yield* CalendarRepo
      const sync = yield* prepareCalendarSync
      const { writes } = yield* CalendarSyncProvider

      const createEvent = (event: CalendarEventWrite) => {
        const sourceId = event.sourceId ?? localSourceId
        return sourceId === localSourceId
          ? repo.createEvent(event)
          : repo.withGoogleOperation(
              Effect.gen(function* () {
                const source = yield* repo.getGoogleSource(sourceId)
                if (writes === undefined) {
                  return yield* unavailable()
                }
                const externalId = yield* writes.create(source, event)
                return yield* repo.saveGoogleEvent(source.id, externalId, event)
              })
            )
      }

      const withGoogleEvent = <A, E>(
        id: string,
        operation: (
          provider: NonNullable<typeof writes>,
          source: CalendarSource,
          externalId: string
        ) => Effect.Effect<A, E>
      ) =>
        repo.withGoogleOperation(
          Effect.gen(function* () {
            const current = yield* repo.getEvent(id)
            if (writes === undefined || current.externalId === null) {
              return yield* unavailable()
            }
            const source = yield* repo.getGoogleSource(current.sourceId)
            return yield* operation(writes, source, current.externalId)
          })
        )

      const updateEvent = Effect.fn('calendar.rpc.updateEvent')(function* (id: string, event: CalendarEventWrite) {
        const current = yield* repo.getEvent(id)
        if (event.sourceId !== undefined && event.sourceId !== current.sourceId) {
          return yield* CalendarValidationError.make({ message: 'An event cannot move between calendar sources' })
        }
        if (current.sourceId === localSourceId) {
          return yield* repo.updateEvent(id, event)
        }
        return yield* withGoogleEvent(id, (remote, source, externalId) =>
          remote
            .update(source, externalId, event)
            .pipe(Effect.andThen(repo.saveGoogleEvent(source.id, externalId, event)))
        )
      })

      const deleteEvent = Effect.fn('calendar.rpc.deleteEvent')(function* (id: string) {
        const current = yield* repo.getEvent(id)
        if (current.sourceId === localSourceId) {
          return yield* repo.deleteEvent(id)
        }
        return yield* withGoogleEvent(id, (remote, source, externalId) =>
          remote.delete(source, externalId).pipe(Effect.andThen(repo.removeGoogleEvent(id)))
        )
      })

      return {
        'calendar.listEvents': repo.listEvents,
        'calendar.getEvent': ({ id }) => repo.getEvent(id),
        'calendar.createEvent': (event) => createEvent(event).pipe(Effect.tap(calendarChanged)),
        'calendar.updateEvent': ({ id, event }) => updateEvent(id, event).pipe(Effect.tap(calendarChanged)),
        'calendar.deleteEvent': ({ id }) => deleteEvent(id).pipe(Effect.tap(calendarChanged)),
        'calendar.getDayNote': ({ dateIso }) => repo.getDayNote(dateIso).pipe(Effect.map(Option.getOrNull)),
        'calendar.upsertDayNote': ({ dateIso, note }) =>
          repo.upsertDayNote(dateIso, note).pipe(Effect.tap(() => onChange('dayNote'))),
        'calendar.listSources': () =>
          repo.listSources().pipe(
            Effect.map(
              Arr.map(({ id, name, provider, lastSyncAt, isActive, ownerMemberId, colorToken }) => ({
                id,
                name,
                provider,
                lastSyncAt,
                isActive,
                ownerMemberId,
                colorToken,
              }))
            )
          ),
        'calendar.updateSource': (source) =>
          repo.withGoogleOperation(repo.updateSource(source)).pipe(Effect.tap(calendarChanged)),
        'calendar.disconnectSource': ({ id }) =>
          repo.withGoogleOperation(repo.disconnectSource(id)).pipe(Effect.tap(calendarChanged)),
        'calendar.triggerSync': () => sync().pipe(Effect.tap(calendarChanged)),
      }
    })
  )
}
