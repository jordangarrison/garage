import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as SqlClient from 'effect/sql/SqlClient'

import { CalendarNotFoundError, CalendarReadOnlyError, CalendarRepoError, CalendarValidationError } from './errors.js'
import { CalendarEvent, CalendarSource, DateIso, DayNote, EventRange } from './schema.js'
import type { CalendarEventWrite, CalendarMember, DayNoteWrite } from './schema.js'

export const localSourceId = 'local'

export const demoMembers: ReadonlyArray<CalendarMember> = [
  { id: 'alex', displayName: 'Alex', colorToken: 'blue' },
  { id: 'sam', displayName: 'Sam', colorToken: 'green' },
]

export interface GoogleSourceConfig {
  readonly id: string
  readonly name: string
  readonly externalCalendarId: string
  readonly isActive: boolean
}

export type CalendarSyncChange =
  | { readonly kind: 'upsert'; readonly externalId: string; readonly event: CalendarEventWrite }
  | { readonly kind: 'delete'; readonly externalId: string }

export interface CalendarSyncBatch {
  readonly mode: 'replace' | 'incremental'
  readonly changes: ReadonlyArray<CalendarSyncChange>
  readonly syncToken: string
}

const EventJson = Schema.fromJsonString(CalendarEvent)
const NoteJson = Schema.fromJsonString(DayNote)
const EventRows = Schema.Array(Schema.Struct({ data: EventJson }))
const NoteRows = Schema.Array(Schema.Struct({ data: NoteJson }))
const SourceRows = Schema.Array(
  CalendarSource.mapFields((fields) => ({
    ...fields,
    isActive: Schema.Literals([0, 1]),
  }))
)

const storageError = (operation: string) => CalendarRepoError.make({ message: `Could not ${operation}` })
const invalid = (message: string) => CalendarValidationError.make({ message })

export class CalendarRepo extends Context.Service<CalendarRepo>()('@garage/calendar/repo/CalendarRepo', {
  make: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const random = yield* SecureRandom.SecureRandom

    // Bun's SQLite layer enables WAL by default; the composition root owns the connection.
    yield* sql`PRAGMA foreign_keys = ON`.pipe(Effect.mapError(() => storageError('enable calendar foreign keys')))
    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`CREATE TABLE IF NOT EXISTS calendar_sources (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        provider TEXT NOT NULL CHECK (provider IN ('local', 'google')),
        externalCalendarId TEXT,
        syncToken TEXT,
        lastSyncAt INTEGER,
        isActive INTEGER NOT NULL CHECK (isActive IN (0, 1))
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY NOT NULL,
        sourceId TEXT NOT NULL REFERENCES calendar_sources (id),
        externalId TEXT,
        startAtMs INTEGER NOT NULL,
        endAtMs INTEGER NOT NULL CHECK (endAtMs > startAtMs),
        data TEXT NOT NULL,
        UNIQUE (sourceId, externalId)
      )`
          yield* sql`CREATE INDEX IF NOT EXISTS calendar_events_range ON calendar_events (startAtMs, endAtMs)`
          yield* sql`CREATE TABLE IF NOT EXISTS calendar_day_notes (
        dateIso TEXT PRIMARY KEY NOT NULL,
        data TEXT NOT NULL
      )`
          yield* sql`INSERT INTO calendar_sources (id, name, provider, isActive)
        VALUES (${localSourceId}, 'Local', 'local', 1) ON CONFLICT (id) DO NOTHING`
        })
      )
      .pipe(Effect.mapError(() => storageError('migrate calendar tables')))

    const listSources = Effect.fn('calendar.repo.listSources')(function* () {
      const rows = yield* sql`SELECT id, name, provider, externalCalendarId, syncToken, lastSyncAt, isActive
        FROM calendar_sources ORDER BY name, id`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(SourceRows)),
        Effect.mapError(() => storageError('list calendar sources'))
      )
      return Arr.map(rows, (row) => ({ ...row, isActive: row.isActive === 1 }))
    })

    const listEvents = Effect.fn('calendar.repo.listEvents')(function* (range: EventRange) {
      const { startAtMs, endAtMs } = yield* Schema.decodeEffect(EventRange)(range).pipe(
        Effect.mapError(() => invalid('The query end must be after the start'))
      )
      const rows = yield* sql`SELECT e.data FROM calendar_events e JOIN calendar_sources s ON s.id = e.sourceId
        WHERE s.isActive = 1 AND e.startAtMs < ${endAtMs} AND e.endAtMs > ${startAtMs}
        ORDER BY e.startAtMs, e.id`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(EventRows)),
        Effect.mapError(() => storageError('list calendar events'))
      )
      return Arr.map(rows, (row) => row.data)
    })

    const getEvent = Effect.fn('calendar.repo.getEvent')(function* (id: string) {
      const [row] = yield* sql`SELECT e.data FROM calendar_events e JOIN calendar_sources s ON s.id = e.sourceId
        WHERE e.id = ${id} AND s.isActive = 1`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(EventRows)),
        Effect.mapError(() => storageError('read calendar event'))
      )
      if (row === undefined) {
        return yield* CalendarNotFoundError.make({ message: 'Calendar event not found' })
      }
      return row.data
    })

    const saveEvent = Effect.fn('calendar.repo.saveEvent')(function* (
      event: CalendarEvent,
      onConflict: 'ignore' | 'update'
    ) {
      const data = yield* Schema.encodeEffect(EventJson)(event).pipe(
        Effect.mapError(() => invalid('Invalid calendar event'))
      )
      const conflict =
        onConflict === 'ignore'
          ? sql`ON CONFLICT (id) DO NOTHING`
          : sql`ON CONFLICT (id) DO UPDATE SET startAtMs = excluded.startAtMs, endAtMs = excluded.endAtMs, data = excluded.data`
      yield* sql`INSERT INTO calendar_events (id, sourceId, externalId, startAtMs, endAtMs, data)
        VALUES (${event.id}, ${event.sourceId}, ${event.externalId}, ${event.startAtMs}, ${event.endAtMs}, ${data}) ${conflict}`.pipe(
        Effect.mapError(() => storageError('save calendar event'))
      )
      return event
    })

    const createEvent = Effect.fn('calendar.repo.createEvent')(function* (event: CalendarEventWrite) {
      const id = yield* random.uuidV4()
      const data = { ...event, id, sourceId: localSourceId, externalId: null }
      const json = yield* Schema.encodeEffect(EventJson)(data).pipe(
        Effect.mapError(() => invalid('Invalid calendar event'))
      )
      yield* sql`INSERT INTO calendar_events (id, sourceId, startAtMs, endAtMs, data)
        VALUES (${id}, ${localSourceId}, ${event.startAtMs}, ${event.endAtMs}, ${json})`.pipe(
        Effect.mapError(() => storageError('create calendar event'))
      )
      return data
    })

    const requireLocalEvent = Effect.fn('calendar.repo.requireLocalEvent')(function* (id: string) {
      const event = yield* getEvent(id)
      if (event.sourceId !== localSourceId) {
        return yield* CalendarReadOnlyError.make({ message: 'Imported events are read-only' })
      }
      return event
    })

    const updateEvent = Effect.fn('calendar.repo.updateEvent')(function* (id: string, event: CalendarEventWrite) {
      const update = Effect.gen(function* () {
        yield* requireLocalEvent(id)
        return yield* saveEvent({ ...event, id, sourceId: localSourceId, externalId: null }, 'update')
      })
      return yield* sql
        .withTransaction(update)
        .pipe(Effect.catchTag('SqlError', () => Effect.fail(storageError('update calendar event'))))
    })

    const deleteEvent = Effect.fn('calendar.repo.deleteEvent')(function* (id: string) {
      const remove = Effect.gen(function* () {
        yield* requireLocalEvent(id)
        yield* sql`DELETE FROM calendar_events WHERE id = ${id}`
      })
      yield* sql
        .withTransaction(remove)
        .pipe(Effect.catchTag('SqlError', () => Effect.fail(storageError('delete calendar event'))))
    })

    const getDayNote = Effect.fn('calendar.repo.getDayNote')(function* (dateIso: string) {
      yield* Schema.decodeEffect(DateIso)(dateIso).pipe(Effect.mapError(() => invalid('Invalid day note date')))
      const [row] = yield* sql`SELECT data FROM calendar_day_notes WHERE dateIso = ${dateIso}`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(NoteRows)),
        Effect.mapError(() => storageError('read day note'))
      )
      return Option.fromUndefinedOr(row?.data)
    })

    const upsertDayNote = Effect.fn('calendar.repo.upsertDayNote')(function* (dateIso: string, note: DayNoteWrite) {
      const updatedAtMs = yield* Clock.currentTimeMillis
      const data = { ...note, dateIso, updatedAtMs }
      const json = yield* Schema.encodeEffect(NoteJson)(data).pipe(Effect.mapError(() => invalid('Invalid day note')))
      yield* sql`INSERT INTO calendar_day_notes (dateIso, data) VALUES (${dateIso}, ${json})
        ON CONFLICT (dateIso) DO UPDATE SET data = excluded.data`.pipe(
        Effect.mapError(() => storageError('save day note'))
      )
      return data
    })

    const upsertGoogleSource = Effect.fn('calendar.repo.upsertGoogleSource')(function* (config: GoogleSourceConfig) {
      if (config.id === localSourceId) {
        return yield* invalid('The local source ID is reserved')
      }
      const source = yield* Schema.decodeEffect(CalendarSource)({
        ...config,
        lastSyncAt: null,
        syncToken: null,
        provider: 'google',
      }).pipe(Effect.mapError(() => invalid('Invalid Google source')))
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`DELETE FROM calendar_events WHERE sourceId IN (
          SELECT id FROM calendar_sources WHERE id = ${source.id} AND externalCalendarId <> ${source.externalCalendarId}
        )`
            yield* sql`INSERT INTO calendar_sources (id, name, provider, externalCalendarId, isActive)
          VALUES (${source.id}, ${source.name}, 'google', ${source.externalCalendarId}, ${source.isActive ? 1 : 0})
          ON CONFLICT (id) DO UPDATE SET name = excluded.name, isActive = excluded.isActive,
            syncToken = CASE WHEN externalCalendarId = excluded.externalCalendarId THEN syncToken END,
            lastSyncAt = CASE WHEN externalCalendarId = excluded.externalCalendarId THEN lastSyncAt END,
            externalCalendarId = excluded.externalCalendarId`
          })
        )
        .pipe(Effect.mapError(() => storageError('configure Google calendar source')))
    })

    const applySync = Effect.fn('calendar.repo.applySync')(function* (
      source: CalendarSource,
      batch: CalendarSyncBatch
    ) {
      if (batch.syncToken.length === 0) {
        return yield* invalid('Sync did not supply a cursor')
      }
      const importedAt = yield* Clock.currentTimeMillis
      const update = Effect.gen(function* () {
        const [updated] =
          yield* sql`UPDATE calendar_sources SET syncToken = ${batch.syncToken}, lastSyncAt = ${importedAt}
          WHERE id = ${source.id} AND provider = 'google' AND isActive = 1
            AND externalCalendarId IS ${source.externalCalendarId} AND syncToken IS ${source.syncToken}
            AND lastSyncAt IS ${source.lastSyncAt} RETURNING id`
        if (updated === undefined) {
          return false
        }
        if (batch.mode === 'replace') {
          yield* sql`DELETE FROM calendar_events WHERE sourceId = ${source.id}`
        }
        yield* Effect.forEach(
          batch.changes,
          (change) => {
            if (change.kind === 'delete') {
              return sql`DELETE FROM calendar_events WHERE sourceId = ${source.id} AND externalId = ${change.externalId}`.pipe(
                Effect.asVoid,
                Effect.mapError(() => storageError('remove imported event'))
              )
            }
            // Length-prefix the source ID so that compound IDs cannot collide with each other or local UUIDs.
            return saveEvent(
              {
                ...change.event,
                id: `google:${source.id.length}:${source.id}:${change.externalId}`,
                sourceId: source.id,
                externalId: change.externalId,
              },
              'update'
            ).pipe(Effect.asVoid)
          },
          { concurrency: 1, discard: true }
        )
        return true
      })
      return yield* sql
        .withTransaction(update)
        .pipe(Effect.catchTag('SqlError', () => Effect.fail(storageError('apply Google calendar changes'))))
    })

    const seedDemo = Effect.fn('calendar.repo.seedDemo')(function* () {
      const now = yield* Clock.currentTimeMillis
      const hour = 3_600_000
      const day = 24 * hour
      const today = Math.floor(now / day) * day
      const samples = [
        {
          id: 'demo-breakfast',
          title: 'Family breakfast',
          startAtMs: today + 8 * hour,
          endAtMs: today + 9 * hour,
          memberIds: ['alex', 'sam'],
        },
        {
          id: 'demo-library',
          title: 'Library visit',
          startAtMs: today + day + 16 * hour,
          endAtMs: today + day + 17 * hour,
          memberIds: ['sam'],
        },
        {
          id: 'demo-game',
          title: 'Game night',
          startAtMs: today + 2 * day + 18 * hour,
          endAtMs: today + 2 * day + 20 * hour,
          memberIds: ['alex'],
        },
      ]
      yield* sql
        .withTransaction(
          Effect.forEach(
            samples,
            (sample) =>
              saveEvent(
                {
                  ...sample,
                  sourceId: localSourceId,
                  externalId: null,
                  description: '',
                  location: '',
                  allDay: false,
                },
                'ignore'
              ),
            { concurrency: 1, discard: true }
          )
        )
        .pipe(Effect.catchTag('SqlError', () => Effect.fail(storageError('seed demo calendar'))))
    })

    return {
      listSources,
      listEvents,
      getEvent,
      createEvent,
      updateEvent,
      deleteEvent,
      getDayNote,
      upsertDayNote,
      upsertGoogleSource,
      applySync,
      seedDemo,
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export const seedDemoCalendar = Effect.fn('calendar.seedDemo')(function* () {
  const repo = yield* CalendarRepo
  yield* repo.seedDemo()
})
