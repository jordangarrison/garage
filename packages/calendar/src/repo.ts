import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as MutableHashMap from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Semaphore from 'effect/Semaphore'
import * as SqlClient from 'effect/sql/SqlClient'
import * as Str from 'effect/String'

import { CalendarNotFoundError, CalendarReadOnlyError, CalendarRepoError, CalendarValidationError } from './errors.js'
import { CalendarEvent, CalendarSource, DateIso, DayNote, DayNoteRange, EventRange, InkStrokeColors } from './schema.js'
import type { CalendarEventUpdate, CalendarEventWrite, CalendarMember, DayNoteWrite, UpdateSource } from './schema.js'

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
  readonly encryptedRefreshToken?: Uint8Array
}

export type CalendarSyncChange =
  | {
      readonly kind: 'upsert'
      readonly externalId: string
      readonly recurringEventId?: CalendarEvent['recurringEventId']
      readonly event: CalendarEventWrite
    }
  | { readonly kind: 'delete'; readonly externalId: string }

export interface CalendarSyncBatch {
  readonly mode: 'replace' | 'incremental'
  readonly changes: ReadonlyArray<CalendarSyncChange>
  readonly syncToken: string
}

const EventJson = Schema.fromJsonString(CalendarEvent)
const NoteJson = Schema.fromJsonString(DayNote.mapFields(({ strokeColors: _, ...fields }) => fields))
const StrokeColorsJson = Schema.fromJsonString(InkStrokeColors)
const EventRows = Schema.Array(Schema.Struct({ data: EventJson }))
// Track overrides separately so an explicit empty assignment survives a sync.
const OccurrenceRow = Schema.Struct({ data: EventJson, member_override: Schema.Literals([0, 1]) })
const OccurrenceRows = Schema.Array(OccurrenceRow)
const MemberIdsJson = Schema.fromJsonString(CalendarEvent.fields.memberIds)
const SeriesMemberRows = Schema.Array(Schema.Struct({ member_ids_json: MemberIdsJson }))
const sameMemberIds = Arr.makeEquivalence(Str.Equivalence)
const NoteRows = Schema.Array(Schema.Struct({ data: NoteJson, stroke_colors_json: StrokeColorsJson }))
const toDayNote = ({ data, stroke_colors_json }: (typeof NoteRows.Type)[number]): DayNote => ({
  ...data,
  strokeColors: stroke_colors_json,
})
const SourceRows = Schema.Array(
  CalendarSource.mapFields((fields) => ({
    ...fields,
    isActive: Schema.Literals([0, 1]),
  }))
)
const TokenRows = Schema.Array(Schema.Struct({ encrypted_refresh_token: Schema.NullOr(Schema.Uint8Array) }))

// Length-prefix the source ID so compound IDs cannot collide with each other or local UUIDs.
const googleEventId = (sourceId: string, externalId: string) => `google:${sourceId.length}:${sourceId}:${externalId}`

const storageError = (operation: string) => CalendarRepoError.make({ message: `Could not ${operation}` })
const invalid = (message: string) => CalendarValidationError.make({ message })
const sourceNotFound = () => CalendarNotFoundError.make({ message: 'Google calendar source not found' })
const requireUpdatedSource = (rows: ReadonlyArray<unknown>) =>
  Arr.isReadonlyArrayEmpty(rows) ? Effect.fail(sourceNotFound()) : Effect.void

export class CalendarRepo extends Context.Service<CalendarRepo>()('@garage/calendar/repo/CalendarRepo', {
  make: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const random = yield* SecureRandom.SecureRandom
    // Do not apply a pull made before a concurrent Google write or disconnect.
    const googleOperations = yield* Semaphore.make(1)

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
        isActive INTEGER NOT NULL CHECK (isActive IN (0, 1)),
        encrypted_refresh_token BLOB,
        owner_member_id TEXT,
        color_token TEXT NOT NULL DEFAULT 'blue'
      )`
          const columns = yield* sql<{ name: string }>`PRAGMA table_info(calendar_sources)`
          if (!Arr.some(columns, ({ name }) => name === 'encrypted_refresh_token')) {
            yield* sql`ALTER TABLE calendar_sources ADD COLUMN encrypted_refresh_token BLOB`
          }
          if (!Arr.some(columns, ({ name }) => name === 'owner_member_id')) {
            yield* sql`ALTER TABLE calendar_sources ADD COLUMN owner_member_id TEXT`
          }
          if (!Arr.some(columns, ({ name }) => name === 'color_token')) {
            yield* sql`ALTER TABLE calendar_sources ADD COLUMN color_token TEXT NOT NULL DEFAULT 'blue'`
            yield* sql`UPDATE calendar_sources SET color_token = 'ochre' WHERE provider = 'google'`
          }
          yield* sql`CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY NOT NULL,
        sourceId TEXT NOT NULL REFERENCES calendar_sources (id),
        externalId TEXT,
        recurring_event_id TEXT,
        member_override INTEGER NOT NULL DEFAULT 0 CHECK (member_override IN (0, 1)),
        startAtMs INTEGER NOT NULL,
        endAtMs INTEGER NOT NULL CHECK (endAtMs > startAtMs),
        data TEXT NOT NULL,
        UNIQUE (sourceId, externalId)
      )`
          const eventColumns = yield* sql<{ name: string }>`PRAGMA table_info(calendar_events)`
          if (!Arr.some(eventColumns, ({ name }) => name === 'recurring_event_id')) {
            yield* sql`ALTER TABLE calendar_events ADD COLUMN recurring_event_id TEXT`
            yield* sql`UPDATE calendar_events SET data = json_set(data, '$.recurringEventId', NULL)`
            // A full pull discovers series IDs for events already imported under an incremental cursor.
            yield* sql`UPDATE calendar_sources SET syncToken = NULL WHERE provider = 'google'`
          }
          if (!Arr.some(eventColumns, ({ name }) => name === 'member_override')) {
            yield* sql`ALTER TABLE calendar_events ADD COLUMN member_override INTEGER NOT NULL DEFAULT 0
              CHECK (member_override IN (0, 1))`
            yield* sql`UPDATE calendar_events SET member_override = 1
              WHERE externalId IS NOT NULL AND json_array_length(data, '$.memberIds') > 0`
          }
          yield* sql`CREATE INDEX IF NOT EXISTS calendar_events_range ON calendar_events (startAtMs, endAtMs)`
          yield* sql`CREATE INDEX IF NOT EXISTS calendar_events_series ON calendar_events (sourceId, recurring_event_id)`
          yield* sql`CREATE TABLE IF NOT EXISTS calendar_series_members (
        source_id TEXT NOT NULL REFERENCES calendar_sources (id),
        recurring_event_id TEXT NOT NULL,
        member_ids_json TEXT NOT NULL,
        PRIMARY KEY (source_id, recurring_event_id)
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS calendar_day_notes (
        dateIso TEXT PRIMARY KEY NOT NULL,
        data TEXT NOT NULL,
        stroke_colors_json TEXT NOT NULL DEFAULT '[]'
      )`
          const noteColumns = yield* sql<{ name: string }>`PRAGMA table_info(calendar_day_notes)`
          if (!Arr.some(noteColumns, ({ name }) => name === 'stroke_colors_json')) {
            yield* sql`ALTER TABLE calendar_day_notes ADD COLUMN stroke_colors_json TEXT NOT NULL DEFAULT '[]'`
          }
          yield* sql`INSERT INTO calendar_sources (id, name, provider, isActive)
        VALUES (${localSourceId}, 'Local', 'local', 1) ON CONFLICT (id) DO NOTHING`
        })
      )
      .pipe(Effect.mapError(() => storageError('migrate calendar tables')))

    const listSources = Effect.fn('calendar.repo.listSources')(function* () {
      const rows = yield* sql`SELECT id, name, provider, externalCalendarId, syncToken, lastSyncAt, isActive,
        owner_member_id AS ownerMemberId, color_token AS colorToken FROM calendar_sources ORDER BY name, id`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(SourceRows)),
        Effect.mapError(() => storageError('list calendar sources'))
      )
      return Arr.map(rows, (row) => ({ ...row, isActive: row.isActive === 1 }))
    })

    const getGoogleSource = Effect.fn('calendar.repo.getGoogleSource')(function* (id: string) {
      const sources = yield* listSources()
      const source = Arr.findFirst(sources, (item) => item.id === id && item.provider === 'google')
      if (Option.isNone(source)) {
        return yield* sourceNotFound()
      }
      return source.value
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

    const getOccurrence = Effect.fn('calendar.repo.getOccurrence')(function* (id: string) {
      const [row] = yield* sql`SELECT e.data, e.member_override FROM calendar_events e
        JOIN calendar_sources s ON s.id = e.sourceId WHERE e.id = ${id} AND s.isActive = 1`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(OccurrenceRows)),
        Effect.mapError(() => storageError('read calendar event'))
      )
      if (row === undefined) {
        return yield* CalendarNotFoundError.make({ message: 'Calendar event not found' })
      }
      return row
    })

    const getEvent = (id: string) => getOccurrence(id).pipe(Effect.map((row) => row.data))

    const saveEvent = Effect.fn('calendar.repo.saveEvent')(function* (
      event: CalendarEvent,
      onConflict: 'ignore' | 'update',
      memberOverride: 0 | 1 = 0
    ) {
      const data = yield* Schema.encodeEffect(EventJson)(event).pipe(
        Effect.mapError(() => invalid('Invalid calendar event'))
      )
      const conflict =
        onConflict === 'ignore'
          ? sql`ON CONFLICT (id) DO NOTHING`
          : sql`ON CONFLICT (id) DO UPDATE SET startAtMs = excluded.startAtMs, endAtMs = excluded.endAtMs,
              recurring_event_id = excluded.recurring_event_id, member_override = excluded.member_override,
              data = excluded.data`
      yield* sql`INSERT INTO calendar_events
        (id, sourceId, externalId, recurring_event_id, member_override, startAtMs, endAtMs, data)
        VALUES (${event.id}, ${event.sourceId}, ${event.externalId}, ${event.recurringEventId}, ${memberOverride},
          ${event.startAtMs}, ${event.endAtMs}, ${data}) ${conflict}`.pipe(
        Effect.mapError(() => storageError('save calendar event'))
      )
      return event
    })

    const createEvent = Effect.fn('calendar.repo.createEvent')(function* (event: CalendarEventWrite) {
      const id = yield* random.uuidV4()
      return yield* saveEvent(
        { ...event, id, sourceId: localSourceId, externalId: null, recurringEventId: null },
        'update'
      )
    })

    const saveGoogleEvent = (sourceId: string, externalId: string, event: CalendarEventWrite) =>
      saveEvent(
        { ...event, id: googleEventId(sourceId, externalId), sourceId, externalId, recurringEventId: null },
        'update',
        Arr.isReadonlyArrayEmpty(event.memberIds) ? 0 : 1
      )

    const requireLocalEvent = Effect.fn('calendar.repo.requireLocalEvent')(function* (id: string) {
      const event = yield* getEvent(id)
      if (event.sourceId !== localSourceId) {
        return yield* CalendarReadOnlyError.make({ message: 'Imported events are read-only' })
      }
      return event
    })

    const updateEvent = Effect.fn('calendar.repo.updateEvent')(function* (id: string, event: CalendarEventUpdate) {
      const update = Effect.gen(function* () {
        const { data: current, member_override } = yield* getOccurrence(id)
        const { applyMembersToSeries, sourceId, ...fields } = event
        if (sourceId !== undefined && sourceId !== current.sourceId) {
          return yield* invalid('An event cannot move between calendar sources')
        }
        const recurringEventId = current.recurringEventId
        const applyToSeries = recurringEventId !== null && applyMembersToSeries === true
        const explicitOverride =
          current.externalId !== null &&
          ((recurringEventId !== null && applyMembersToSeries === false) ||
            !sameMemberIds(fields.memberIds, current.memberIds))
        const saved = yield* saveEvent(
          { ...current, ...fields },
          'update',
          !applyToSeries && (explicitOverride || member_override === 1) ? 1 : 0
        )
        if (applyToSeries) {
          const memberIdsJson = yield* Schema.encodeEffect(MemberIdsJson)(saved.memberIds).pipe(
            Effect.mapError(() => invalid('Invalid calendar members'))
          )
          yield* sql`INSERT INTO calendar_series_members (source_id, recurring_event_id, member_ids_json)
            VALUES (${saved.sourceId}, ${recurringEventId}, ${memberIdsJson})
            ON CONFLICT (source_id, recurring_event_id) DO UPDATE SET member_ids_json = excluded.member_ids_json`
          yield* sql`UPDATE calendar_events SET data = json_set(data, '$.memberIds', json(${memberIdsJson})),
              member_override = 0
            WHERE sourceId = ${saved.sourceId} AND recurring_event_id = ${recurringEventId} AND id <> ${id}`
        }
        return saved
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

    const removeGoogleEvent = Effect.fn('calendar.repo.removeGoogleEvent')(function* (id: string) {
      yield* sql`DELETE FROM calendar_events WHERE id = ${id} AND externalId IS NOT NULL`.pipe(
        Effect.mapError(() => storageError('delete Google calendar event'))
      )
    })

    const getDayNote = Effect.fn('calendar.repo.getDayNote')(function* (dateIso: string) {
      yield* Schema.decodeEffect(DateIso)(dateIso).pipe(Effect.mapError(() => invalid('Invalid day note date')))
      const [row] = yield* sql`SELECT data, stroke_colors_json FROM calendar_day_notes WHERE dateIso = ${dateIso}`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(NoteRows)),
        Effect.mapError(() => storageError('read day note'))
      )
      return Option.map(Option.fromUndefinedOr(row), toDayNote)
    })

    const listDayNotes = Effect.fn('calendar.repo.listDayNotes')(function* (range: DayNoteRange) {
      const { startDateIso, endDateIso } = yield* Schema.decodeEffect(DayNoteRange)(range).pipe(
        Effect.mapError(() => invalid('Invalid day note range'))
      )
      const rows = yield* sql`SELECT data, stroke_colors_json FROM calendar_day_notes
        WHERE dateIso BETWEEN ${startDateIso} AND ${endDateIso} ORDER BY dateIso`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(NoteRows)),
        Effect.mapError(() => storageError('list day notes'))
      )
      return Arr.map(rows, toDayNote)
    })

    const upsertDayNote = Effect.fn('calendar.repo.upsertDayNote')(function* (dateIso: string, note: DayNoteWrite) {
      const updatedAtMs = yield* Clock.currentTimeMillis
      const { strokeColors = [], ...content } = note
      const data = { ...content, dateIso, updatedAtMs }
      const json = yield* Schema.encodeEffect(NoteJson)(data).pipe(Effect.mapError(() => invalid('Invalid day note')))
      const colorsJson = yield* Schema.encodeEffect(StrokeColorsJson)(strokeColors).pipe(
        Effect.mapError(() => invalid('Invalid ink colors'))
      )
      yield* sql`INSERT INTO calendar_day_notes (dateIso, data, stroke_colors_json) VALUES (${dateIso}, ${json}, ${colorsJson})
        ON CONFLICT (dateIso) DO UPDATE SET data = excluded.data, stroke_colors_json = excluded.stroke_colors_json`.pipe(
        Effect.mapError(() => storageError('save day note'))
      )
      return { ...data, strokeColors }
    })

    const setDayNoteText = Effect.fn('calendar.repo.setDayNoteText')(function* (dateIso: string, text: string) {
      // Read and write in one transaction so a concurrent ink edit is not lost.
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const existing = yield* getDayNote(dateIso)
            const { strokes, strokeColors = [] } = Option.getOrElse(existing, () => ({
              strokes: [],
              strokeColors: [],
            }))
            return yield* upsertDayNote(dateIso, { text, strokes, strokeColors })
          })
        )
        .pipe(Effect.catchTag('SqlError', () => Effect.fail(storageError('save day note text'))))
    })

    const setSourceRefreshToken = Effect.fn('calendar.repo.setSourceRefreshToken')(function* (
      id: string,
      encryptedBlob: Uint8Array
    ) {
      yield* sql`UPDATE calendar_sources SET encrypted_refresh_token = ${encryptedBlob}
        WHERE id = ${id} AND provider = 'google' RETURNING id`.pipe(
        Effect.mapError(() => storageError('save encrypted calendar token')),
        Effect.flatMap(requireUpdatedSource)
      )
    })

    const getSourceRefreshToken = Effect.fn('calendar.repo.getSourceRefreshToken')(function* (id: string) {
      const [row] = yield* sql`SELECT encrypted_refresh_token FROM calendar_sources WHERE id = ${id}`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(TokenRows)),
        Effect.mapError(() => storageError('read encrypted calendar token'))
      )
      return Option.fromNullishOr(row?.encrypted_refresh_token)
    })

    const updateSource = Effect.fn('calendar.repo.updateSource')(function* ({
      id,
      isActive,
      ownerMemberId,
      colorToken,
      name,
    }: UpdateSource) {
      const update = sql`UPDATE calendar_sources SET
          name = COALESCE(${name ?? null}, name),
          color_token = COALESCE(${colorToken ?? null}, color_token),
          isActive = CASE WHEN provider = 'google' THEN ${isActive ? 1 : 0} ELSE isActive END,
          owner_member_id = CASE WHEN provider = 'google' THEN ${ownerMemberId} ELSE owner_member_id END
        WHERE id = ${id} RETURNING id`
      yield* update.pipe(
        Effect.mapError(() => storageError('update calendar source')),
        Effect.flatMap(requireUpdatedSource)
      )
    })

    const disconnectSource = Effect.fn('calendar.repo.disconnectSource')(function* (id: string) {
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`DELETE FROM calendar_events WHERE sourceId = ${id} AND sourceId <> ${localSourceId}`
            yield* sql`DELETE FROM calendar_series_members WHERE source_id = ${id}`
            yield* sql`DELETE FROM calendar_sources WHERE id = ${id} AND provider = 'google' RETURNING id`.pipe(
              Effect.flatMap(requireUpdatedSource)
            )
          })
        )
        .pipe(Effect.catchTag('SqlError', () => Effect.fail(storageError('disconnect calendar source'))))
    })

    const upsertGoogleSource = Effect.fn('calendar.repo.upsertGoogleSource')(function* (config: GoogleSourceConfig) {
      if (config.id === localSourceId) {
        return yield* invalid('The local source ID is reserved')
      }
      const source = yield* Schema.decodeEffect(CalendarSource)({
        ...config,
        lastSyncAt: null,
        syncToken: null,
        ownerMemberId: null,
        provider: 'google',
        colorToken: 'ochre',
      }).pipe(Effect.mapError(() => invalid('Invalid Google source')))
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`DELETE FROM calendar_events WHERE sourceId IN (
          SELECT id FROM calendar_sources WHERE id = ${source.id} AND externalCalendarId <> ${source.externalCalendarId}
        )`
            yield* sql`DELETE FROM calendar_series_members WHERE source_id IN (
          SELECT id FROM calendar_sources WHERE id = ${source.id} AND externalCalendarId <> ${source.externalCalendarId}
        )`
            yield* sql`INSERT INTO calendar_sources (id, name, provider, externalCalendarId, isActive, color_token)
          VALUES (${source.id}, ${source.name}, 'google', ${source.externalCalendarId}, ${source.isActive ? 1 : 0},
            ${source.colorToken})
          ON CONFLICT (id) DO UPDATE SET
            name = CASE WHEN externalCalendarId = excluded.externalCalendarId THEN calendar_sources.name ELSE excluded.name END,
            isActive = CASE WHEN ${config.encryptedRefreshToken !== undefined ? 1 : 0} = 1
              AND externalCalendarId = excluded.externalCalendarId THEN isActive ELSE excluded.isActive END,
            syncToken = CASE WHEN externalCalendarId = excluded.externalCalendarId THEN syncToken END,
            lastSyncAt = CASE WHEN externalCalendarId = excluded.externalCalendarId THEN lastSyncAt END,
            encrypted_refresh_token = CASE WHEN externalCalendarId = excluded.externalCalendarId THEN encrypted_refresh_token END,
            externalCalendarId = excluded.externalCalendarId`
            if (config.encryptedRefreshToken !== undefined) {
              yield* setSourceRefreshToken(source.id, config.encryptedRefreshToken)
            }
          })
        )
        .pipe(Effect.mapError(() => storageError('configure Google calendar source')))
    })

    const getSeriesMemberIds = Effect.fn('calendar.repo.getSeriesMemberIds')(function* (
      sourceId: string,
      recurringEventId: string
    ) {
      const [series] = yield* sql`SELECT member_ids_json FROM calendar_series_members
        WHERE source_id = ${sourceId} AND recurring_event_id = ${recurringEventId}`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(SeriesMemberRows)),
        Effect.mapError(() => storageError('read calendar series members'))
      )
      return series?.member_ids_json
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
        const priorOccurrences = MutableHashMap.empty<string, typeof OccurrenceRow.Type>()
        if (batch.mode === 'replace') {
          const rows = yield* sql`SELECT data, member_override FROM calendar_events WHERE sourceId = ${source.id}`.pipe(
            Effect.flatMap(Schema.decodeUnknownEffect(OccurrenceRows)),
            Effect.mapError(() => storageError('read previous Google calendar events'))
          )
          for (const row of rows) {
            MutableHashMap.set(priorOccurrences, row.data.id, row)
          }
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
            return Effect.gen(function* () {
              const id = googleEventId(source.id, change.externalId)
              const previous =
                batch.mode === 'replace'
                  ? MutableHashMap.get(priorOccurrences, id).pipe(Option.getOrUndefined)
                  : yield* getOccurrence(id).pipe(Effect.catchTag('CalendarNotFoundError', () => Effect.undefined))
              const recurringEventId = change.recurringEventId ?? null
              const memberOverride = previous?.member_override ?? 0
              const seriesMemberIds =
                recurringEventId !== null && memberOverride === 0
                  ? yield* getSeriesMemberIds(source.id, recurringEventId)
                  : undefined
              yield* saveEvent(
                {
                  ...change.event,
                  id,
                  sourceId: source.id,
                  externalId: change.externalId,
                  recurringEventId,
                  memberIds: seriesMemberIds ?? previous?.data.memberIds ?? change.event.memberIds,
                },
                'update',
                memberOverride
              )
            })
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
                  recurringEventId: null,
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
      getGoogleSource,
      setSourceRefreshToken,
      getSourceRefreshToken,
      updateSource,
      disconnectSource,
      withGoogleOperation: <A, E, R>(operation: Effect.Effect<A, E, R>) => googleOperations.withPermit(operation),
      listEvents,
      getEvent,
      createEvent,
      updateEvent,
      deleteEvent,
      saveGoogleEvent,
      removeGoogleEvent,
      getDayNote,
      listDayNotes,
      upsertDayNote,
      setDayNoteText,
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
