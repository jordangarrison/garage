import { listEvents } from '@distilled.cloud/google-workspace/calendar_v3'
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import { CalendarSyncError } from './errors.js'
import { CalendarRepo } from './repo.js'
import type { CalendarSyncBatch, CalendarSyncChange } from './repo.js'
import { CalendarEventWrite, DateIso } from './schema.js'
import type { CalendarSource } from './schema.js'

const GoogleTime = Schema.Struct({
  date: Schema.optionalKey(DateIso),
  dateTime: Schema.optionalKey(Schema.String.check(Schema.isPattern(/(?:Z|[+-]\d{2}:\d{2})$/u))),
})

const GoogleEvent = Schema.Struct({
  id: Schema.NonEmptyString,
  status: Schema.optionalKey(Schema.String),
  summary: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  start: Schema.optionalKey(GoogleTime),
  end: Schema.optionalKey(GoogleTime),
})

const GooglePage = Schema.Struct({
  items: GoogleEvent.pipe(Schema.Array, Schema.optionalKey),
  nextPageToken: Schema.optionalKey(Schema.NonEmptyString),
  nextSyncToken: Schema.optionalKey(Schema.NonEmptyString),
})

const toMillis = (input: typeof GoogleTime.Type) =>
  Option.fromUndefinedOr(input.date ?? input.dateTime).pipe(
    Option.flatMap(DateTime.make),
    Option.map(DateTime.toEpochMillis),
    Option.getOrUndefined
  )

const invalidGoogleData = () => CalendarSyncError.make({ message: 'Google returned invalid calendar data' })

const toChange = Effect.fn('calendar.google.toChange')(function* (item: typeof GoogleEvent.Type) {
  const change: CalendarSyncChange = { kind: 'delete', externalId: item.id }
  if (item.status === 'cancelled') {
    return change
  }
  const { start, end } = item
  if (start === undefined || end === undefined || (start.date === undefined) !== (end.date === undefined)) {
    return yield* invalidGoogleData()
  }
  const event = yield* Schema.decodeUnknownEffect(CalendarEventWrite)({
    title: Str.trim(item.summary ?? '') || 'Untitled event',
    description: item.description ?? '',
    location: item.location ?? '',
    startAtMs: toMillis(start),
    endAtMs: toMillis(end),
    allDay: start.date !== undefined,
    memberIds: [],
  }).pipe(Effect.mapError(invalidGoogleData))
  return { kind: 'upsert', externalId: item.id, event } satisfies CalendarSyncChange
})

interface CalendarSyncService {
  readonly pull: (source: CalendarSource) => Effect.Effect<Option.Option<CalendarSyncBatch>, CalendarSyncError>
}

export class CalendarSyncProvider extends Context.Service<CalendarSyncProvider, CalendarSyncService>()(
  '@garage/calendar/google/CalendarSyncProvider'
) {
  static readonly make = Effect.gen(function* () {
    // The SDK binds its HTTP and credential services when yielded.
    const listGoogleEvents = yield* listEvents
    const pullGooglePages = Effect.fn('calendar.google.pullPages')(function* (
      calendarId: string,
      syncToken: Option.Option<string>
    ) {
      const pages = yield* listGoogleEvents
        .pages({
          calendarId,
          syncToken: Option.getOrUndefined(syncToken),
          singleEvents: true,
          showDeleted: true,
          timeZone: 'UTC',
        })
        .pipe(
          Stream.mapEffect((page) =>
            Schema.decodeUnknownEffect(GooglePage)(page).pipe(Effect.mapError(invalidGoogleData))
          ),
          Stream.runCollect
        )
      const lastPage = Arr.last(pages)
      if (
        Option.isNone(lastPage) ||
        lastPage.value.nextPageToken !== undefined ||
        lastPage.value.nextSyncToken === undefined
      ) {
        return yield* CalendarSyncError.make({ message: 'Google did not finish the calendar sync' })
      }
      const changes = yield* Effect.forEach(
        Arr.flatMap(pages, (page) => page.items ?? []),
        toChange,
        { concurrency: 1 }
      )
      return {
        mode: Option.isNone(syncToken) ? 'replace' : 'incremental',
        changes,
        syncToken: lastPage.value.nextSyncToken,
      } satisfies CalendarSyncBatch
    })
    const pull = Effect.fn('calendar.google.pull')(function* (source: CalendarSource) {
      const calendarId = source.externalCalendarId
      if (calendarId === null) {
        return Option.none<CalendarSyncBatch>()
      }
      const syncToken = Option.fromNullOr(source.syncToken)
      const request = pullGooglePages(calendarId, syncToken).pipe(
        // 410 is not a declared status in this SDK, so it comes back as the unknown-status error.
        Effect.catchTag('UnknownGoogleWorkspaceError', (error) =>
          error.status === 410 && Option.isSome(syncToken)
            ? pullGooglePages(calendarId, Option.none())
            : Effect.fail(error)
        ),
        Effect.catchIf(
          (error) => !Schema.is(CalendarSyncError)(error),
          () =>
            Effect.fail(
              CalendarSyncError.make({
                message: 'Could not sync Google Calendar',
              })
            )
        )
      )
      const batch = yield* request
      return Option.some(batch)
    })
    return { pull }
  })

  static readonly layer = Layer.effect(this, this.make)
}

export const calendarSyncDisabled = Layer.succeed(CalendarSyncProvider, {
  pull: () => Effect.succeedNone,
})

export const prepareCalendarSync = Effect.gen(function* () {
  const repo = yield* CalendarRepo
  const provider = yield* CalendarSyncProvider
  return Effect.fn('calendar.sync.run')(function* () {
    const allSources = yield* repo.listSources()
    const sources = Arr.filter(allSources, (source) => source.isActive && source.provider === 'google')
    const synced = yield* Effect.forEach(
      sources,
      Effect.fn('calendar.sync.source')(function* (source) {
        const batch = yield* provider.pull(source)
        if (Option.isNone(batch)) {
          return false
        }
        return yield* repo
          .applySync(source, batch.value)
          .pipe(
            Effect.catchTag('CalendarValidationError', () =>
              Effect.fail(CalendarSyncError.make({ message: 'Invalid calendar changes' }))
            )
          )
      }),
      { concurrency: 1 }
    )
    const syncedSources = Arr.filter(synced, (didSync) => didSync).length
    return { syncedSources, skippedSources: sources.length - syncedSources }
  })
})

export const syncCalendars = prepareCalendarSync.pipe(Effect.flatMap((run) => run()))
