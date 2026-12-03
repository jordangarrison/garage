import { Command, Query } from '@effect/ui'
import {
  CalendarEvent,
  CalendarEventWrite,
  CalendarMember,
  DayNote,
  DayNoteWrite,
  ListEventsResponse,
  ListSourcesResponse,
  TriggerSyncResponse,
} from '@garage/calendar'
import type { EventRange } from '@garage/calendar'
import {
  Checklist,
  ChecklistCheck,
  ChecklistWeekQuery,
  ChecklistWeekResponse,
  ChecklistWrite,
  ListChecklistsResponse,
  ToggleCheckWrite,
} from '@garage/checklists'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { setWeekCheck } from './checklist-helpers.js'
import { HubApiError } from './errors.js'

// Hub metadata belongs to the server. Keep its wire shape here without importing server code.
const HubHealth = Schema.Struct({ ok: Schema.Literal(true), demoMode: Schema.Boolean })
const ExternalFeedItem = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Schema.NonEmptyString,
  url: Schema.optionalKey(Schema.NonEmptyString),
})
const HubBootstrap = Schema.Struct({
  members: Schema.Array(CalendarMember),
  demoMode: Schema.Boolean,
  feeds: Schema.Array(ExternalFeedItem),
})

export const CalendarEventsTag = Query.Tag('hub/calendar-events')
export const DayNotesTag = Query.Tag('hub/day-notes')
export const CalendarSourcesTag = Query.Tag('hub/calendar-sources')
const ChecklistsTag = Query.Tag('hub/checklists')
const ChecklistWeekTag = Query.Tag('hub/checklist-week')

const apiError = (operation: string, cause: { readonly message: string }): HubApiError =>
  HubApiError.make({ message: `Could not ${operation}: ${cause.message}` })

const encodePathSegment = (value: string): string => encodeURIComponent(value)
const checklistsPath = '/api/checklists'
const checklistPath = (id: string): string => `${checklistsPath}/${encodePathSegment(id)}`
const checklistWeekFields = { checklistId: Schema.NonEmptyString, ...ChecklistWeekQuery.fields }

export class HubApi extends Context.Service<HubApi>()('@garage/hub-web/api/HubApi', {
  make: Effect.gen(function* () {
    const rawClient = yield* HttpClient.HttpClient
    const client = rawClient.pipe(HttpClient.filterStatusOk)

    const getHealth = Effect.fn('hubWeb.getHealth')(function* () {
      return yield* client.get('/api/hub/health').pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(HubHealth)),
        Effect.mapError((cause) => apiError('check hub health', cause))
      )
    })

    const getBootstrap = Effect.fn('hubWeb.getBootstrap')(function* () {
      return yield* client.get('/api/hub/bootstrap').pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(HubBootstrap)),
        Effect.mapError((cause) => apiError('load hub bootstrap', cause))
      )
    })

    const listEvents = Effect.fn('hubWeb.listEvents')(function* (range: EventRange) {
      return yield* client
        .get('/api/calendar/events', {
          urlParams: {
            startAtMs: String(range.startAtMs),
            endAtMs: String(range.endAtMs),
          },
        })
        .pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(ListEventsResponse)),
          Effect.mapError((cause) => apiError('load calendar events', cause))
        )
    })

    const getEvent = Effect.fn('hubWeb.getEvent')(function* (id: string) {
      return yield* client.get(`/api/calendar/events/${encodePathSegment(id)}`).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(CalendarEvent)),
        Effect.mapError((cause) => apiError('load calendar event', cause))
      )
    })

    const createEvent = Effect.fn('hubWeb.createEvent')(function* (payload: CalendarEventWrite) {
      return yield* HttpClientRequest.post('/api/calendar/events').pipe(
        HttpClientRequest.schemaBodyJson(CalendarEventWrite)(payload),
        Effect.flatMap(client.execute),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(CalendarEvent)),
        Effect.mapError((cause) => apiError('create calendar event', cause))
      )
    })

    const updateEvent = Effect.fn('hubWeb.updateEvent')(function* (id: string, payload: CalendarEventWrite) {
      return yield* HttpClientRequest.put(`/api/calendar/events/${encodePathSegment(id)}`).pipe(
        HttpClientRequest.schemaBodyJson(CalendarEventWrite)(payload),
        Effect.flatMap(client.execute),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(CalendarEvent)),
        Effect.mapError((cause) => apiError('update calendar event', cause))
      )
    })

    const deleteEvent = Effect.fn('hubWeb.deleteEvent')(function* (id: string) {
      yield* HttpClientRequest.make('DELETE')(`/api/calendar/events/${encodePathSegment(id)}`).pipe(
        client.execute,
        Effect.asVoid,
        Effect.mapError((cause) => apiError('delete calendar event', cause))
      )
    })

    const getDayNote = Effect.fn('hubWeb.getDayNote')(function* (dateIso: string) {
      return yield* client.get(`/api/calendar/day-notes/${encodePathSegment(dateIso)}`).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.NullOr(DayNote))),
        Effect.mapBoth({
          onSuccess: Option.fromNullishOr,
          onFailure: (cause) => apiError('load day note', cause),
        })
      )
    })

    const upsertDayNote = Effect.fn('hubWeb.upsertDayNote')(function* (dateIso: string, payload: DayNoteWrite) {
      return yield* HttpClientRequest.put(`/api/calendar/day-notes/${encodePathSegment(dateIso)}`).pipe(
        HttpClientRequest.schemaBodyJson(DayNoteWrite)(payload),
        Effect.flatMap(client.execute),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(DayNote)),
        Effect.mapError((cause) => apiError('save day note', cause))
      )
    })

    const listSources = Effect.fn('hubWeb.listSources')(function* () {
      return yield* client.get('/api/calendar/sources').pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(ListSourcesResponse)),
        Effect.mapError((cause) => apiError('load calendar sources', cause))
      )
    })

    const triggerSync = Effect.fn('hubWeb.triggerSync')(function* () {
      return yield* HttpClientRequest.post('/api/calendar/sync').pipe(
        client.execute,
        Effect.flatMap(HttpClientResponse.schemaBodyJson(TriggerSyncResponse)),
        Effect.mapError((cause) => apiError('sync calendars', cause))
      )
    })

    const listChecklists = Effect.fn('hubWeb.listChecklists')(function* () {
      return yield* client.get(checklistsPath).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(ListChecklistsResponse)),
        Effect.mapError((cause) => apiError('load checklists', cause))
      )
    })

    const getChecklistWeek = Effect.fn('hubWeb.getChecklistWeek')(function* (input: {
      readonly checklistId: string
      readonly weekStartIso: string
    }) {
      return yield* client
        .get(`${checklistPath(input.checklistId)}/week`, {
          urlParams: { weekStartIso: input.weekStartIso },
        })
        .pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(ChecklistWeekResponse)),
          Effect.mapError((cause) => apiError('load checklist week', cause))
        )
    })

    const saveChecklist = Effect.fn('hubWeb.saveChecklist')(function* (input: {
      readonly id: Option.Option<string>
      readonly payload: ChecklistWrite
    }) {
      const request = Option.match(input.id, {
        onNone: () => HttpClientRequest.post(checklistsPath),
        onSome: (id) => HttpClientRequest.put(checklistPath(id)),
      })
      return yield* request.pipe(
        HttpClientRequest.schemaBodyJson(ChecklistWrite)(input.payload),
        Effect.flatMap(client.execute),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Checklist)),
        Effect.mapError((cause) => apiError('save checklist', cause))
      )
    })

    const deleteChecklist = Effect.fn('hubWeb.deleteChecklist')(function* (id: string) {
      yield* HttpClientRequest.make('DELETE')(checklistPath(id)).pipe(
        client.execute,
        Effect.asVoid,
        Effect.mapError((cause) => apiError('delete checklist', cause))
      )
    })

    const toggleChecklistCheck = Effect.fn('hubWeb.toggleChecklistCheck')(function* (input: {
      readonly checklistId: string
      readonly payload: ToggleCheckWrite
    }) {
      return yield* HttpClientRequest.put(`${checklistPath(input.checklistId)}/checks`).pipe(
        HttpClientRequest.schemaBodyJson(ToggleCheckWrite)(input.payload),
        Effect.flatMap(client.execute),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(ChecklistCheck)),
        Effect.mapError((cause) => apiError('change checklist check', cause))
      )
    })

    return {
      getHealth,
      getBootstrap,
      listEvents,
      getEvent,
      createEvent,
      updateEvent,
      deleteEvent,
      getDayNote,
      upsertDayNote,
      listSources,
      triggerSync,
      listChecklists,
      getChecklistWeek,
      saveChecklist,
      deleteChecklist,
      toggleChecklistCheck,
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export class GetBootstrap extends Query.Service<GetBootstrap>()('hub/GetBootstrap', {
  args: {},
  success: HubBootstrap,
  error: HubApiError,
  staleTime: Duration.minutes(5),
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return () => api.getBootstrap()
    })
  )
}

export class ListEvents extends Query.Service<ListEvents>()('hub/ListEvents', {
  args: {
    startAtMs: Schema.Finite,
    endAtMs: Schema.Finite,
  },
  success: ListEventsResponse,
  error: HubApiError,
  staleTime: Duration.seconds(15),
  refetchInterval: Duration.minutes(1),
  tags: [CalendarEventsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return (range) => api.listEvents(range)
    })
  )
}

export class GetDayNote extends Query.Service<GetDayNote>()('hub/GetDayNote', {
  args: {
    dateIso: Schema.String,
  },
  success: Schema.Option(DayNote),
  error: HubApiError,
  staleTime: Duration.seconds(10),
  refetchInterval: Duration.minutes(1),
  tags: [DayNotesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ dateIso }) => api.getDayNote(dateIso)
    })
  )
}

export class ListSources extends Query.Service<ListSources>()('hub/ListSources', {
  args: {},
  success: ListSourcesResponse,
  error: HubApiError,
  staleTime: Duration.seconds(30),
  tags: [CalendarSourcesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return () => api.listSources()
    })
  )
}

export class ListChecklists extends Query.Service<ListChecklists>()('hub/ListChecklists', {
  args: {},
  success: ListChecklistsResponse,
  error: HubApiError,
  staleTime: Duration.seconds(15),
  refetchInterval: Duration.minutes(1),
  tags: [ChecklistsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return () => api.listChecklists()
    })
  )
}

export class GetChecklistWeek extends Query.Service<GetChecklistWeek>()('hub/GetChecklistWeek', {
  args: checklistWeekFields,
  success: ChecklistWeekResponse,
  error: HubApiError,
  staleTime: Duration.seconds(15),
  refetchInterval: Duration.minutes(1),
  tags: [ChecklistWeekTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return api.getChecklistWeek
    })
  )
}

export class ToggleChecklistCheckCommand extends Command.Service<ToggleChecklistCheckCommand>()(
  'hub/ToggleChecklistCheck',
  {
    args: { ...checklistWeekFields, ...ToggleCheckWrite.fields },
    success: ChecklistCheck,
    error: HubApiError,
    mode: 'queue',
    group: ['itemId', 'dateIso'],
    optimistic: ({ checklistId, weekStartIso, ...check }) => [
      GetChecklistWeek.patch({ checklistId, weekStartIso }, (week) =>
        setWeekCheck({ week, check: { ...check, checklistId, updatedAtMs: 0 } })
      ),
    ],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ checklistId, itemId, dateIso, checked }) =>
        api.toggleChecklistCheck({ checklistId, payload: { itemId, dateIso, checked } })
    })
  )
}

export class SaveChecklistCommand extends Command.Service<SaveChecklistCommand>()('hub/SaveChecklist', {
  args: { id: Schema.Option(Schema.NonEmptyString), payload: ChecklistWrite },
  success: Checklist,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [ChecklistsTag, ChecklistWeekTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return api.saveChecklist
    })
  )
}

export class DeleteChecklistCommand extends Command.Service<DeleteChecklistCommand>()('hub/DeleteChecklist', {
  args: { id: Schema.NonEmptyString },
  success: Schema.Void,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [ChecklistsTag, ChecklistWeekTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ id }) => api.deleteChecklist(id)
    })
  )
}

export const HubQueriesLayer = Layer.mergeAll(
  GetBootstrap.layer,
  ListEvents.layer,
  GetDayNote.layer,
  ListSources.layer,
  ListChecklists.layer,
  GetChecklistWeek.layer
)
