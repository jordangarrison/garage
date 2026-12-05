import { Command, Query } from '@effect/ui'
import {
  CalendarMember,
  DayNote,
  DayNoteRange,
  ListDayNotesResponse,
  ListEventsResponse,
  ListSourcesResponse,
  SourceIdParams,
  TriggerSyncResponse,
  UpdateSource,
} from '@garage/calendar'
import type { CalendarEventUpdate, CalendarEventWrite, DayNoteWrite, EventRange } from '@garage/calendar'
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
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as Schema from 'effect/Schema'

import { setWeekCheck } from './checklist-helpers.js'
import { HubApiError } from './errors.js'
import { HubBootstrap, HubRpcGroup, HubSettings, MemberWrite } from './rpc.js'

export const BootstrapTag = Query.Tag('hub/bootstrap')

export const CalendarEventsTag = Query.Tag('hub/calendar-events')
export const DayNotesTag = Query.Tag('hub/day-notes')
export const CalendarSourcesTag = Query.Tag('hub/calendar-sources')
export const ChecklistsTag = Query.Tag('hub/checklists')
export const ChecklistWeekTag = Query.Tag('hub/checklist-week')

const apiError = (operation: string) => (cause: { readonly message: string }) =>
  HubApiError.make({ message: `Could not ${operation}: ${cause.message}` })

const checklistWeekFields = { checklistId: Schema.NonEmptyString, ...ChecklistWeekQuery.fields }

export class HubApi extends Context.Service<HubApi>()('@garage/hub-web/api/HubApi', {
  make: Effect.gen(function* () {
    const client = yield* RpcClient.make(HubRpcGroup, { flatten: true })
    return {
      getBootstrap: client('hub.bootstrap', undefined).pipe(
        Effect.mapError(apiError('load hub bootstrap')),
        Effect.withSpan('hubWeb.getBootstrap')
      ),
      saveMember: (write: typeof MemberWrite.Type) =>
        client('hub.saveMember', write).pipe(
          Effect.mapError(apiError('save family member')),
          Effect.withSpan('hubWeb.saveMember')
        ),
      deleteMember: (id: string) =>
        client('hub.deleteMember', { id }).pipe(
          Effect.mapError(apiError('delete family member')),
          Effect.withSpan('hubWeb.deleteMember')
        ),
      updateSettings: (settings: HubSettings) =>
        client('hub.updateSettings', settings).pipe(
          Effect.mapError(apiError('save hub settings')),
          Effect.withSpan('hubWeb.updateSettings')
        ),
      listEvents: (range: EventRange) =>
        client('calendar.listEvents', range).pipe(
          Effect.mapError(apiError('load calendar events')),
          Effect.withSpan('hubWeb.listEvents')
        ),
      getEvent: (id: string) =>
        client('calendar.getEvent', { id }).pipe(
          Effect.mapError(apiError('load calendar event')),
          Effect.withSpan('hubWeb.getEvent')
        ),
      createEvent: (event: CalendarEventWrite) =>
        client('calendar.createEvent', event).pipe(
          Effect.mapError(apiError('create calendar event')),
          Effect.withSpan('hubWeb.createEvent')
        ),
      updateEvent: (id: string, event: CalendarEventUpdate) =>
        client('calendar.updateEvent', { id, event }).pipe(
          Effect.mapError(apiError('update calendar event')),
          Effect.withSpan('hubWeb.updateEvent')
        ),
      deleteEvent: (id: string) =>
        client('calendar.deleteEvent', { id }).pipe(
          Effect.mapError(apiError('delete calendar event')),
          Effect.withSpan('hubWeb.deleteEvent')
        ),
      listDayNotes: (range: DayNoteRange) =>
        client('calendar.listDayNotes', range).pipe(
          Effect.mapError(apiError('load day notes')),
          Effect.withSpan('hubWeb.listDayNotes')
        ),
      getDayNote: (dateIso: string) =>
        client('calendar.getDayNote', { dateIso }).pipe(
          Effect.mapBoth({ onSuccess: Option.fromNullishOr, onFailure: apiError('load day note') }),
          Effect.withSpan('hubWeb.getDayNote')
        ),
      upsertDayNote: (dateIso: string, note: DayNoteWrite) =>
        client('calendar.upsertDayNote', { dateIso, note }).pipe(
          Effect.mapError(apiError('save day note')),
          Effect.withSpan('hubWeb.upsertDayNote')
        ),
      listSources: client('calendar.listSources', undefined).pipe(
        Effect.mapError(apiError('load calendar sources')),
        Effect.withSpan('hubWeb.listSources')
      ),
      updateSource: (source: UpdateSource) =>
        client('calendar.updateSource', source).pipe(
          Effect.mapError(apiError('update calendar source')),
          Effect.withSpan('hubWeb.updateSource')
        ),
      disconnectSource: (source: typeof SourceIdParams.Type) =>
        client('calendar.disconnectSource', source).pipe(
          Effect.mapError(apiError('disconnect calendar source')),
          Effect.withSpan('hubWeb.disconnectSource')
        ),
      triggerSync: client('calendar.triggerSync', undefined).pipe(
        Effect.mapError(apiError('sync calendars')),
        Effect.withSpan('hubWeb.triggerSync')
      ),
      listChecklists: client('checklists.list', undefined).pipe(
        Effect.mapError(apiError('load checklists')),
        Effect.withSpan('hubWeb.listChecklists')
      ),
      getChecklistWeek: ({
        checklistId,
        weekStartIso,
      }: {
        readonly checklistId: string
        readonly weekStartIso: string
      }) =>
        client('checklists.getWeek', { id: checklistId, weekStartIso }).pipe(
          Effect.mapError(apiError('load checklist week')),
          Effect.withSpan('hubWeb.getChecklistWeek')
        ),
      saveChecklist: ({ id, payload }: { readonly id: Option.Option<string>; readonly payload: ChecklistWrite }) =>
        Option.match(id, {
          onNone: () => client('checklists.create', payload),
          onSome: (value) => client('checklists.update', { id: value, checklist: payload }),
        }).pipe(Effect.mapError(apiError('save checklist')), Effect.withSpan('hubWeb.saveChecklist')),
      deleteChecklist: (id: string) =>
        client('checklists.delete', { id }).pipe(
          Effect.mapError(apiError('delete checklist')),
          Effect.withSpan('hubWeb.deleteChecklist')
        ),
      toggleChecklistCheck: ({
        checklistId,
        payload,
      }: {
        readonly checklistId: string
        readonly payload: ToggleCheckWrite
      }) =>
        client('checklists.toggleCheck', { id: checklistId, ...payload }).pipe(
          Effect.mapError(apiError('change checklist check')),
          Effect.withSpan('hubWeb.toggleChecklistCheck')
        ),
      subscribeUpdates: client('hub.subscribeUpdates', undefined),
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
  tags: [BootstrapTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return () => api.getBootstrap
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

export class ListDayNotes extends Query.Service<ListDayNotes>()('hub/ListDayNotes', {
  args: DayNoteRange,
  success: ListDayNotesResponse,
  error: HubApiError,
  staleTime: Duration.seconds(10),
  refetchInterval: Duration.minutes(1),
  tags: [DayNotesTag],
}) {
  static readonly layer = this.toLayer(Effect.map(HubApi, (api) => api.listDayNotes))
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
      return () => api.listSources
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
      return () => api.listChecklists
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

export class UpdateSourceCommand extends Command.Service<UpdateSourceCommand>()('hub/UpdateSource', {
  args: UpdateSource.fields,
  success: Schema.Void,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [CalendarEventsTag, CalendarSourcesTag],
}) {
  static readonly layer = this.toLayer(Effect.map(HubApi, (api) => api.updateSource))
}

export class DisconnectSourceCommand extends Command.Service<DisconnectSourceCommand>()('hub/DisconnectSource', {
  args: SourceIdParams.fields,
  success: Schema.Void,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [CalendarEventsTag, CalendarSourcesTag],
}) {
  static readonly layer = this.toLayer(Effect.map(HubApi, (api) => api.disconnectSource))
}

export class TriggerSyncCommand extends Command.Service<TriggerSyncCommand>()('hub/TriggerSync', {
  args: {},
  success: TriggerSyncResponse,
  error: HubApiError,
  mode: 'switch',
  invalidates: () => [CalendarEventsTag, CalendarSourcesTag],
}) {
  static readonly layer = this.toLayer(Effect.map(HubApi, (api) => () => api.triggerSync))
}

export class SaveMemberCommand extends Command.Service<SaveMemberCommand>()('hub/SaveMember', {
  args: MemberWrite.fields,
  success: CalendarMember,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [BootstrapTag],
}) {
  static readonly layer = this.toLayer(Effect.map(HubApi, (api) => api.saveMember))
}

export class DeleteMemberCommand extends Command.Service<DeleteMemberCommand>()('hub/DeleteMember', {
  args: { id: Schema.NonEmptyString },
  success: Schema.Void,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [BootstrapTag],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      HubApi,
      (api) =>
        ({ id }) =>
          api.deleteMember(id)
    )
  )
}

export class UpdateHubSettingsCommand extends Command.Service<UpdateHubSettingsCommand>()('hub/UpdateSettings', {
  args: HubSettings.fields,
  success: HubSettings,
  error: HubApiError,
  mode: 'queue',
  invalidates: () => [BootstrapTag],
}) {
  static readonly layer = this.toLayer(Effect.map(HubApi, (api) => api.updateSettings))
}

export const HubQueriesLayer = Layer.mergeAll(
  GetBootstrap.layer,
  ListEvents.layer,
  GetDayNote.layer,
  ListDayNotes.layer,
  ListSources.layer,
  ListChecklists.layer,
  GetChecklistWeek.layer
)
