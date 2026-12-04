import {
  deleteEvents,
  getEvents,
  insertEvents,
  listCalendarList,
  listEvents,
  updateEvents,
} from '@distilled.cloud/google-workspace/calendar_v3'
import { Credentials } from '@distilled.cloud/google-workspace/Credentials'
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import type * as Redacted from 'effect/Redacted'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import { TokenCipher } from './crypto.js'
import { CalendarSyncError, googleError } from './errors.js'
import { GoogleOAuthClient } from './oauth.js'
import { CalendarRepo } from './repo.js'
import type { CalendarSyncBatch, CalendarSyncChange } from './repo.js'
import { CalendarEventWrite, DateIso } from './schema.js'
import type { CalendarSource } from './schema.js'

const GoogleTime = Schema.Struct({
  date: DateIso.pipe(Schema.NullOr, Schema.optionalKey),
  dateTime: Schema.String.check(Schema.isPattern(/(?:Z|[+-]\d{2}:\d{2})$/u)).pipe(Schema.NullOr, Schema.optionalKey),
})

const GoogleEvent = Schema.Struct({
  id: Schema.NonEmptyString,
  recurringEventId: Schema.NonEmptyString.pipe(Schema.NullOr, Schema.optionalKey),
  status: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
  summary: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
  description: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
  location: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
  start: GoogleTime.pipe(Schema.NullOr, Schema.optionalKey),
  end: GoogleTime.pipe(Schema.NullOr, Schema.optionalKey),
})

const GooglePage = Schema.Struct({
  items: GoogleEvent.pipe(Schema.Array, Schema.NullOr, Schema.optionalKey),
  nextPageToken: Schema.NonEmptyString.pipe(Schema.NullOr, Schema.optionalKey),
  nextSyncToken: Schema.NonEmptyString.pipe(Schema.NullOr, Schema.optionalKey),
})

const millisPerDay = 86_400_000
const millisPerMinute = 60_000

interface EventBounds {
  readonly startAtMs: number
  readonly endAtMs: number
  readonly allDay: boolean
}

const epochMillis = (value: typeof GoogleTime.Type.date) =>
  Option.fromNullishOr(value).pipe(Option.flatMap(DateTime.make), Option.map(DateTime.toEpochMillis))

const invalidGoogleData = () => CalendarSyncError.make({ message: 'Google returned invalid calendar data' })

// Google omits times on stubs and can send a zero-length span. One bad item must not abort the pull.
const eventBounds = (item: typeof GoogleEvent.Type): Option.Option<EventBounds> => {
  const start = Option.fromNullishOr(item.start)
  const end = Option.fromNullishOr(item.end)
  if (Option.isNone(start) || Option.isNone(end)) {
    return Option.none()
  }
  const allDay = Option.isSome(Option.fromNullishOr(start.value.date))
  const startAt = epochMillis(allDay ? start.value.date : start.value.dateTime)
  const endAt = epochMillis(allDay ? end.value.date : end.value.dateTime)
  if (Option.isNone(startAt) || Option.isNone(endAt)) {
    return Option.none()
  }
  const minimumSpanMs = allDay ? millisPerDay : millisPerMinute
  return Option.some({
    allDay,
    startAtMs: startAt.value,
    endAtMs: endAt.value <= startAt.value ? startAt.value + minimumSpanMs : endAt.value,
  })
}

const toChange = Effect.fn('calendar.google.toChange')(function* (item: typeof GoogleEvent.Type) {
  if (item.status === 'cancelled') {
    return Option.some({ kind: 'delete', externalId: item.id } satisfies CalendarSyncChange)
  }
  const bounds = eventBounds(item)
  if (Option.isNone(bounds)) {
    yield* Effect.logWarning('Skipping Google Calendar event', { reason: 'missing_time' })
    return Option.none<CalendarSyncChange>()
  }
  const decoded = Schema.decodeResult(CalendarEventWrite)({
    title: Str.trim(item.summary ?? '') || 'Untitled event',
    description: item.description ?? '',
    location: item.location ?? '',
    startAtMs: bounds.value.startAtMs,
    endAtMs: bounds.value.endAtMs,
    allDay: bounds.value.allDay,
    memberIds: [],
  })
  if (Result.isFailure(decoded)) {
    yield* Effect.logWarning('Skipping Google Calendar event', { reason: 'invalid_event' })
    return Option.none<CalendarSyncChange>()
  }
  return Option.some({
    kind: 'upsert',
    externalId: item.id,
    recurringEventId: item.recurringEventId ?? null,
    event: decoded.success,
  } satisfies CalendarSyncChange)
})

const missingCredentials = () => CalendarSyncError.make({ message: 'Google Calendar credentials are unavailable' })

const credentialsFor = (accessToken: Redacted.Redacted<string>) => Effect.succeed({ accessToken })

export const listRemoteCalendars = Effect.fn('calendar.google.listRemoteCalendars')(function* (
  accessToken: Redacted.Redacted<string>
) {
  const list = yield* listCalendarList.pipe(Effect.provideService(Credentials, credentialsFor(accessToken)))
  return yield* list.items({}).pipe(
    Stream.filterMap((item) => {
      const { id, primary, accessRole } = item
      const writable = accessRole === 'owner' || accessRole === 'writer' || accessRole === 'writerWithoutPrivateAccess'
      if (item.deleted === true || (primary !== true && !writable) || id === undefined || !Str.isNonEmpty(id)) {
        return Result.failVoid
      }
      return Result.succeed({
        id,
        name: Str.trim(item.summaryOverride ?? item.summary ?? '') || 'Google Calendar',
        primary: primary === true,
      })
    }),
    Stream.runCollect,
    Effect.mapError(googleError('Could not discover Google calendars'))
  )
})

const googleTime = (epochMs: number, allDay: boolean) => {
  const date = DateTime.makeUnsafe(epochMs)
  return allDay ? { date: DateTime.formatIsoDateUtc(date) } : { dateTime: DateTime.formatIso(date) }
}

const googleEventFields = (event: CalendarEventWrite) => ({
  summary: event.title,
  description: event.description,
  location: event.location,
  start: googleTime(event.startAtMs, event.allDay),
  end: googleTime(event.endAtMs, event.allDay),
})

interface CalendarSyncService {
  readonly pull: (source: CalendarSource) => Effect.Effect<Option.Option<CalendarSyncBatch>, CalendarSyncError>
  readonly writes?: {
    readonly create: (source: CalendarSource, event: CalendarEventWrite) => Effect.Effect<string, CalendarSyncError>
    readonly update: (
      source: CalendarSource,
      eventId: string,
      event: CalendarEventWrite
    ) => Effect.Effect<void, CalendarSyncError>
    readonly delete: (source: CalendarSource, eventId: string) => Effect.Effect<void, CalendarSyncError>
  }
}

export class CalendarSyncProvider extends Context.Service<CalendarSyncProvider, CalendarSyncService>()(
  '@garage/calendar/google/CalendarSyncProvider'
) {
  static readonly make = Effect.gen(function* () {
    const repo = yield* CalendarRepo
    const cipher = yield* Effect.serviceOption(TokenCipher)
    const oauth = yield* Effect.serviceOption(GoogleOAuthClient)
    const fallback = yield* Effect.serviceOption(Credentials)
    const decoder = new TextDecoder()

    const resolveCredentials = Effect.fn('calendar.google.resolveCredentials')(function* (sourceId: string) {
      const encrypted = yield* repo
        .getSourceRefreshToken(sourceId)
        .pipe(Effect.mapError(googleError('Could not read Google Calendar credentials')))
      if (Option.isNone(encrypted) || Option.isNone(cipher) || Option.isNone(oauth)) {
        return fallback
      }
      const token = yield* cipher.value
        .decrypt(sourceId, decoder.decode(encrypted.value))
        .pipe(Effect.mapError(googleError('Could not decrypt Google Calendar credentials')))
      const config = yield* oauth.value.refreshAccessToken(token)
      return Option.some(Effect.succeed(config))
    })

    const pullGooglePages = Effect.fn('calendar.google.pullPages')(function* (
      calendarId: string,
      syncToken: Option.Option<string>
    ) {
      const listGoogleEvents = yield* listEvents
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
            Schema.decodeUnknownEffect(GooglePage)(page).pipe(
              Effect.tapError((error) =>
                Effect.logWarning('Google Calendar page failed to decode', { issue: error.message })
              ),
              Effect.mapError(invalidGoogleData)
            )
          ),
          Stream.runCollect
        )
      const lastPage = Arr.last(pages)
      const nextSyncToken = Option.flatMap(lastPage, (page) => Option.fromNullishOr(page.nextSyncToken))
      const nextPageToken = Option.flatMap(lastPage, (page) => Option.fromNullishOr(page.nextPageToken))
      if (Option.isNone(nextSyncToken) || Option.isSome(nextPageToken)) {
        return yield* CalendarSyncError.make({ message: 'Google did not finish the calendar sync' })
      }
      const changes = yield* Effect.forEach(
        Arr.flatMap(pages, (page) => page.items ?? []),
        toChange,
        {
          concurrency: 1,
        }
      )
      return {
        mode: Option.isNone(syncToken) ? 'replace' : 'incremental',
        changes: Arr.getSomes(changes),
        syncToken: nextSyncToken.value,
      } satisfies CalendarSyncBatch
    })
    const pull = Effect.fn('calendar.google.pull')(function* (source: CalendarSource) {
      const calendarId = source.externalCalendarId
      if (calendarId === null) {
        return Option.none<CalendarSyncBatch>()
      }
      const credentials = yield* resolveCredentials(source.id)
      if (Option.isNone(credentials)) {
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
        Effect.provideService(Credentials, credentials.value),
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
    const withCalendar = <A, E, R>(source: CalendarSource, use: (calendarId: string) => Effect.Effect<A, E, R>) =>
      Effect.gen(function* () {
        const calendarId = source.externalCalendarId
        if (!source.isActive || calendarId === null) {
          return yield* CalendarSyncError.make({ message: 'Google Calendar source is not active' })
        }
        const credentials = yield* resolveCredentials(source.id)
        if (Option.isNone(credentials)) {
          return yield* missingCredentials()
        }
        return yield* use(calendarId).pipe(Effect.provideService(Credentials, credentials.value))
      })

    const create = (source: CalendarSource, event: CalendarEventWrite) =>
      withCalendar(source, (calendarId) =>
        Effect.gen(function* () {
          const insert = yield* insertEvents
          const saved = yield* insert({ calendarId, ...googleEventFields(event) })
          return yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(saved.id)
        }).pipe(Effect.mapError(googleError('Could not create Google Calendar event')))
      )

    const update = (source: CalendarSource, eventId: string, event: CalendarEventWrite) =>
      withCalendar(source, (calendarId) =>
        Effect.gen(function* () {
          const get = yield* getEvents
          // Google's update replaces the event. Keep fields Hub does not edit, such as guests and reminders.
          const previous = yield* get({ calendarId, eventId })
          const http = yield* HttpClient.HttpClient
          const updateHttp =
            previous.etag === undefined
              ? http
              : http.pipe(HttpClient.mapRequest(HttpClientRequest.setHeader('if-match', previous.etag)))
          yield* updateEvents({
            ...previous,
            ...googleEventFields(event),
            calendarId,
            eventId,
            conferenceDataVersion: 1,
            supportsAttachments: true,
          }).pipe(Effect.provideService(HttpClient.HttpClient, updateHttp))
        }).pipe(Effect.mapError(googleError('Could not update Google Calendar event')))
      )

    const remove = (source: CalendarSource, eventId: string) =>
      withCalendar(source, (calendarId) =>
        Effect.gen(function* () {
          const removeRemote = yield* deleteEvents
          yield* removeRemote({ calendarId, eventId }).pipe(Effect.catchTag('NotFound', () => Effect.void))
        }).pipe(Effect.mapError(googleError('Could not delete Google Calendar event')))
      )
    // The SDK binds transport and credentials together. Bind each operation at call time
    // with the same transport from app composition and fresh credentials for its source.
    const http = yield* HttpClient.HttpClient
    // ast-grep-ignore: no-reprovide-ambient-service
    const provideHttp = Effect.provideService(HttpClient.HttpClient, http)
    return {
      pull: (source: CalendarSource) => pull(source).pipe(provideHttp),
      writes: {
        create: (source: CalendarSource, event: CalendarEventWrite) => create(source, event).pipe(provideHttp),
        update: (source: CalendarSource, eventId: string, event: CalendarEventWrite) =>
          update(source, eventId, event).pipe(provideHttp),
        delete: (source: CalendarSource, eventId: string) => remove(source, eventId).pipe(provideHttp),
      },
    } satisfies CalendarSyncService
  })

  static readonly layer = Layer.effect(this, this.make)
}

export const calendarSyncDisabled = Layer.succeed(CalendarSyncProvider, {
  pull: () => Effect.succeedNone,
})

export const prepareCalendarSync = Effect.gen(function* () {
  const repo = yield* CalendarRepo
  const provider = yield* CalendarSyncProvider
  const run = Effect.fn('calendar.sync.run')(function* () {
    const allSources = yield* repo.listSources()
    const sources = Arr.filter(allSources, (source) => source.isActive && source.provider === 'google')
    const syncSource = Effect.fn('calendar.sync.source')(function* (id: string) {
      const current = yield* repo.getGoogleSource(id).pipe(
        Effect.asSome,
        Effect.catchTag('CalendarNotFoundError', () => Effect.succeedNone)
      )
      if (Option.isNone(current) || !current.value.isActive) {
        return false
      }
      const batch = yield* provider.pull(current.value)
      if (Option.isNone(batch)) {
        return false
      }
      return yield* repo
        .applySync(current.value, batch.value)
        .pipe(
          Effect.mapError((error) =>
            Predicate.isTagged(error, 'CalendarValidationError')
              ? CalendarSyncError.make({ message: 'Invalid calendar changes' })
              : error
          )
        )
    })
    const outcomes = yield* Effect.forEach(
      sources,
      ({ id }) => repo.withGoogleOperation(syncSource(id)).pipe(Effect.result),
      { concurrency: 1 }
    )
    const syncedSources = Arr.filter(outcomes, (outcome) => Result.isSuccess(outcome) && outcome.success).length
    const failure = Arr.findFirst(outcomes, Result.isFailure)
    if (Option.isSome(failure)) {
      if (syncedSources === 0) {
        return yield* failure.value.failure
      }
      yield* Effect.logWarning('Some active Google Calendar sources did not sync')
    }
    return { syncedSources, skippedSources: sources.length - syncedSources }
  })
  return run
})

export const syncCalendars = prepareCalendarSync.pipe(Effect.flatMap((run) => run()))
