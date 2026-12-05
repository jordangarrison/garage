import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarEvent, CalendarEventUpdate, CalendarEventWrite, CalendarMember, localSourceId } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { CalendarEventsTag, HubApi, ListSources } from '../api.js'
import { buildEventWrite, defaultEventDraft, draftFromEvent } from '../calendar-math.js'
import {
  calendarSourceEditLabelForId,
  calendarSourceOptionLabel,
  calendarSourceSaveHint,
  localCalendarLabel,
  resolveTargetCalendarId,
} from '../calendar-source.js'
import { accentForToken, toggleStringInList } from '../view-helpers.js'

export const EventModalMessage = UiSchema.TaggedEnum({
  UpdatedSource: { value: Schema.String },
  UpdatedTitle: { value: Schema.String },
  UpdatedLocation: { value: Schema.String },
  UpdatedDescription: { value: Schema.String },
  UpdatedStartDate: { value: Schema.String },
  UpdatedStartTime: { value: Schema.String },
  UpdatedEndDate: { value: Schema.String },
  UpdatedEndTime: { value: Schema.String },
  ToggledAllDay: { checked: Schema.Boolean },
  ToggledMember: { memberId: Schema.String },
  ToggledApplyMembersToSeries: { checked: Schema.Boolean },
  SubmittedForm: {},
  ClickedCancel: {},
  ClickedDeletePrompt: {},
  ClickedDeleteCancel: {},
  ClickedDeleteConfirm: {},
  SucceededSave: { event: CalendarEvent },
  FailedSave: { message: Schema.String },
  SucceededDelete: { id: Schema.String },
  FailedDelete: { message: Schema.String },
})

export const EventModalEvents = UiSchema.TaggedEnum({
  Closed: {},
  Saved: { event: CalendarEvent },
  Deleted: { id: Schema.String },
})

export class CreateEventCommand extends Command.Service<CreateEventCommand>()('hub/CreateEvent', {
  args: { payload: CalendarEventWrite },
  success: EventModalMessage,
  mode: 'queue',
  invalidates: () => [CalendarEventsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ payload }) =>
        api.createEvent(payload).pipe(
          Effect.match({
            onSuccess: (event) => EventModalMessage.SucceededSave({ event }),
            onFailure: (error) => EventModalMessage.FailedSave({ message: error.message }),
          })
        )
    })
  )
}

export class UpdateEventCommand extends Command.Service<UpdateEventCommand>()('hub/UpdateEvent', {
  args: { id: Schema.String, payload: CalendarEventUpdate },
  success: EventModalMessage,
  mode: 'queue',
  invalidates: () => [CalendarEventsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ id, payload }) =>
        api.updateEvent(id, payload).pipe(
          Effect.match({
            onSuccess: (event) => EventModalMessage.SucceededSave({ event }),
            onFailure: (error) => EventModalMessage.FailedSave({ message: error.message }),
          })
        )
    })
  )
}

export class DeleteEventCommand extends Command.Service<DeleteEventCommand>()('hub/DeleteEvent', {
  args: { id: Schema.String },
  success: EventModalMessage,
  mode: 'queue',
  invalidates: () => [CalendarEventsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ id }) =>
        api.deleteEvent(id).pipe(
          Effect.match({
            onSuccess: () => EventModalMessage.SucceededDelete({ id }),
            onFailure: (error) => EventModalMessage.FailedDelete({ message: error.message }),
          })
        )
    })
  )
}

// @effect/ui component callable returned by Html.component().make() has a fixed two-argument signature.
// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const EventModal = Html.component({
  name: 'EventModal',
  props: Schema.Struct({
    event: Schema.Option(CalendarEvent),
    defaultDateIso: Schema.String,
    offsetMinutes: Schema.Finite,
    timezone: Schema.String,
    members: Schema.Array(CalendarMember),
  }),
  model: Schema.Struct({
    sourceId: Schema.Option(Schema.String),
    title: Schema.String,
    description: Schema.String,
    location: Schema.String,
    startDateIso: Schema.String,
    startTimeHm: Schema.String,
    endDateIso: Schema.String,
    endTimeHm: Schema.String,
    allDay: Schema.Boolean,
    memberIds: Schema.Array(Schema.String),
    applyMembersToSeries: Schema.Boolean,
    confirmingDelete: Schema.Boolean,
    errorText: Schema.Option(Schema.String),
  }),
  message: EventModalMessage,
  events: EventModalEvents,
  queries: { sources: { query: ListSources, args: () => ({}) } },
}).make({
  init: ($) => {
    const draft = Option.match($.props.event, {
      onNone: () =>
        defaultEventDraft({
          dateIso: $.props.defaultDateIso,
          memberIds: Arr.head($.props.members).pipe(
            Option.map((member) => [member.id]),
            Option.getOrElse(() => [])
          ),
        }),
      onSome: (existing) =>
        draftFromEvent({ event: existing, offsetMinutes: $.props.offsetMinutes, timezone: $.props.timezone }),
    })
    return {
      ...draft,
      sourceId: Option.none(),
      applyMembersToSeries: true,
      confirmingDelete: false,
      errorText: Option.none(),
    }
  },
  update: ($, message) =>
    EventModalMessage.match(message, {
      UpdatedSource: ({ value }) => $.evolve({ sourceId: Option.some(value) }),
      UpdatedTitle: ({ value }) => $.evolve({ title: value, errorText: Option.none() }),
      UpdatedLocation: ({ value }) => $.evolve({ location: value }),
      UpdatedDescription: ({ value }) => $.evolve({ description: value }),
      UpdatedStartDate: ({ value }) =>
        $.evolve({
          startDateIso: value,
          endDateIso: (endDate) => (endDate < value ? value : endDate),
          errorText: Option.none(),
        }),
      UpdatedStartTime: ({ value }) => $.evolve({ startTimeHm: value, errorText: Option.none() }),
      UpdatedEndDate: ({ value }) => $.evolve({ endDateIso: value, errorText: Option.none() }),
      UpdatedEndTime: ({ value }) => $.evolve({ endTimeHm: value, errorText: Option.none() }),
      ToggledAllDay: ({ checked }) => $.evolve({ allDay: checked, errorText: Option.none() }),
      ToggledMember: ({ memberId }) =>
        $.evolve({ memberIds: (ids) => toggleStringInList({ items: ids, target: memberId }) }),
      ToggledApplyMembersToSeries: ({ checked }) => $.evolve({ applyMembersToSeries: checked }),
      ClickedCancel: () => $.emit(EventModalEvents.Closed()),
      ClickedDeletePrompt: () => $.evolve({ confirmingDelete: true, errorText: Option.none() }),
      ClickedDeleteCancel: () => $.evolve({ confirmingDelete: false }),
      ClickedDeleteConfirm: () =>
        Option.match($.props.event, {
          onNone: () => $.model,
          onSome: (existing) =>
            $.evolve({ errorText: Option.none() }).run(DeleteEventCommand.make({ id: existing.id })),
        }),
      SubmittedForm: () => {
        const result = buildEventWrite({
          draft: $.model,
          offsetMinutes: $.props.offsetMinutes,
          timezone: $.props.timezone,
        })
        if (!result.ok) {
          return $.evolve({ errorText: Option.some(result.error) })
        }
        const loadedSources = Predicate.isTagged($.queries.sources, 'Success') ? $.queries.sources.value : []
        const sourceId = resolveTargetCalendarId({ selected: $.model.sourceId, sources: loadedSources })
        return Option.match($.props.event, {
          onNone: () =>
            $.evolve({ errorText: Option.none() }).run(
              CreateEventCommand.make({
                payload: sourceId === localSourceId ? result.value : { ...result.value, sourceId },
              })
            ),
          onSome: (existing) =>
            $.evolve({ errorText: Option.none() }).run(
              UpdateEventCommand.make({
                id: existing.id,
                payload:
                  existing.recurringEventId === null
                    ? result.value
                    : { ...result.value, applyMembersToSeries: $.model.applyMembersToSeries },
              })
            ),
        })
      },
      SucceededSave: ({ event }) => $.emit(EventModalEvents.Saved({ event })),
      FailedSave: ({ message: errorMessage }) => $.evolve({ errorText: Option.some(errorMessage) }),
      SucceededDelete: ({ id }) => $.emit(EventModalEvents.Deleted({ id })),
      FailedDelete: ({ message: errorMessage }) =>
        $.evolve({ confirmingDelete: false, errorText: Option.some(errorMessage) }),
    }),
  view: (h, model) => {
    const isEditing = Option.isSome(h.props.event)
    const isRecurring = Option.exists(h.props.event, (event) => event.recurringEventId !== null)
    const sources = h.queries.sources
    const loadedSources = Predicate.isTagged(sources, 'Success') ? sources.value : []
    const activeGoogle = Arr.filter(loadedSources, (source) => source.provider === 'google' && source.isActive)
    const targetSourceId = resolveTargetCalendarId({ selected: model.sourceId, sources: loadedSources })
    const saveHint = calendarSourceSaveHint({ sourceId: targetSourceId, sources: loadedSources })
    const isBusy = h.isRunning(CreateEventCommand) || h.isRunning(UpdateEventCommand) || h.isRunning(DeleteEventCommand)
    const existingCalendarLabel = (sourceId: string): string => {
      if (Predicate.isTagged(sources, 'Success')) {
        return calendarSourceEditLabelForId({ sourceId, sources: loadedSources })
      }
      if (Predicate.isTagged(sources, 'Failure')) {
        return 'Could not load this calendar.'
      }
      return 'Loading calendar…'
    }
    const existingCalendar = Option.match(h.props.event, {
      onNone: () => undefined,
      onSome: (existing) => {
        const hint = Predicate.isTagged(sources, 'Success')
          ? calendarSourceSaveHint({ sourceId: existing.sourceId, sources: loadedSources })
          : undefined
        return h.div
          .class('mb-4 rounded-xl border border-rule bg-canvas px-3.5 py-3')
          .children(
            h.p.class('text-xs font-medium text-secondary').children('Calendar'),
            h.p.class('mt-1 text-sm font-semibold text-ink').children(existingCalendarLabel(existing.sourceId)),
            hint !== undefined && h.p.class('mt-1 text-xs text-secondary').children(hint)
          )
      },
    })

    const inputClass =
      'touch-target w-full rounded-xl border border-rule bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-action focus:bg-paper disabled:opacity-60'

    return h.div
      .class('fixed inset-0 z-40 flex items-end justify-center bg-scrim/35 p-0 sm:items-center sm:p-4')
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', isEditing ? 'Edit event' : 'New event')
      .children(
        h.div
          .class('paper-card max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-2xl sm:p-6')
          .children(
            h.div
              .class('mb-4 flex items-center justify-between gap-3')
              .children(
                h.h2
                  .class('text-lg font-semibold tracking-tight text-ink')
                  .children(isEditing ? 'Edit Event' : 'New Event'),
                h.button
                  .attr('type', 'button')
                  .attr('aria-label', 'Close modal')
                  .class(
                    'touch-target inline-flex items-center justify-center rounded-lg border border-rule px-3 py-2 text-sm font-medium text-secondary hover:bg-surface'
                  )
                  .on('click', EventModalMessage.ClickedCancel())
                  .children('Close')
              ),
            existingCalendar,
            Option.match(model.errorText, {
              onNone: () => undefined,
              onSome: (err) =>
                h.p
                  .attr('role', 'alert')
                  .class(
                    'mb-4 rounded-xl border border-danger-rule bg-danger-surface px-3.5 py-2.5 text-sm text-danger'
                  )
                  .children(err),
            }),
            h.form
              .attr('novalidate', '')
              .class('flex flex-col gap-4')
              .on('submit', EventModalMessage.SubmittedForm(), { preventDefault: true })
              .children(
                !isEditing &&
                  h.div.class('grid gap-1.5 rounded-xl border border-rule bg-canvas p-3').children(
                    h.label.class('grid gap-1.5').children(
                      h.span.class('text-xs font-medium text-secondary').children('Calendar'),
                      h.select
                        .class(inputClass)
                        .attr('aria-describedby', 'event-calendar-hint')
                        .disabled(isBusy)
                        .on('change', ({ value }) => EventModalMessage.UpdatedSource({ value }))
                        .children(
                          Arr.map(activeGoogle, (source) =>
                            h.option
                              .key(source.id)
                              .attr('value', source.id)
                              .selected(targetSourceId === source.id)
                              .children(calendarSourceOptionLabel(source))
                          ),
                          h.option
                            .key(localSourceId)
                            .attr('value', localSourceId)
                            .selected(targetSourceId === localSourceId)
                            .children(localCalendarLabel)
                        )
                    ),
                    h.p.id('event-calendar-hint').class('text-xs text-secondary').children(saveHint)
                  ),
                h.div.class('flex flex-col gap-1.5').children(
                  h.label.attr('for', 'event-title').class('text-xs font-medium text-secondary').children('Title'),
                  h.input
                    .id('event-title')
                    .attr('type', 'text')
                    .attr('placeholder', 'Family dinner, dentist, soccer practice...')
                    .disabled(isBusy)
                    .class(inputClass)
                    .value(model.title)
                    .on('input', ({ value }) => EventModalMessage.UpdatedTitle({ value }))
                ),
                h.label
                  .class('touch-target inline-flex cursor-pointer items-center gap-3 self-start rounded-lg pr-2')
                  .children(
                    h.input
                      .attr('type', 'checkbox')
                      .disabled(isBusy)
                      .class('h-5 w-5 rounded border-rule-strong accent-action')
                      .checked(model.allDay)
                      .on('change', ({ checked }) => EventModalMessage.ToggledAllDay({ checked })),
                    h.span.class('text-sm font-medium text-ink').children('All-day event')
                  ),
                h.div.class('grid grid-cols-1 gap-3 sm:grid-cols-2').children(
                  h.div.class('flex flex-col gap-1.5').children(
                    h.label
                      .attr('for', 'event-start-date')
                      .class('text-xs font-medium text-secondary')
                      .children('Start date'),
                    h.input
                      .id('event-start-date')
                      .attr('type', 'date')
                      .disabled(isBusy)
                      .class(inputClass)
                      .value(model.startDateIso)
                      .on('input', ({ value }) => EventModalMessage.UpdatedStartDate({ value }))
                  ),
                  !model.allDay &&
                    h.div.class('flex flex-col gap-1.5').children(
                      h.label
                        .attr('for', 'event-start-time')
                        .class('text-xs font-medium text-secondary')
                        .children('Start time'),
                      h.input
                        .id('event-start-time')
                        .attr('type', 'time')
                        .disabled(isBusy)
                        .class(inputClass)
                        .value(model.startTimeHm)
                        .on('input', ({ value }) => EventModalMessage.UpdatedStartTime({ value }))
                    ),
                  h.div.class('flex flex-col gap-1.5').children(
                    h.label
                      .attr('for', 'event-end-date')
                      .class('text-xs font-medium text-secondary')
                      .children('End date'),
                    h.input
                      .id('event-end-date')
                      .attr('type', 'date')
                      .disabled(isBusy)
                      .class(inputClass)
                      .value(model.endDateIso)
                      .on('input', ({ value }) => EventModalMessage.UpdatedEndDate({ value }))
                  ),
                  !model.allDay &&
                    h.div.class('flex flex-col gap-1.5').children(
                      h.label
                        .attr('for', 'event-end-time')
                        .class('text-xs font-medium text-secondary')
                        .children('End time'),
                      h.input
                        .id('event-end-time')
                        .attr('type', 'time')
                        .disabled(isBusy)
                        .class(inputClass)
                        .value(model.endTimeHm)
                        .on('input', ({ value }) => EventModalMessage.UpdatedEndTime({ value }))
                    )
                ),
                h.div.class('flex flex-col gap-1.5').children(
                  h.span.class('text-xs font-medium text-secondary').children('Household members'),
                  h.div.class('flex flex-wrap gap-2').children(
                    Arr.map(h.props.members, (member) => {
                      const selected = Arr.contains(model.memberIds, member.id)
                      const accent = accentForToken(member.colorToken)
                      return h.button
                        .key(member.id)
                        .attr('type', 'button')
                        .attr('aria-pressed', selected ? 'true' : 'false')
                        .disabled(isBusy)
                        .class(
                          'touch-target inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium'
                        )
                        .style({
                          backgroundColor: selected ? accent.background : 'var(--hub-paper)',
                          borderColor: selected ? accent.dot : 'var(--hub-border)',
                          color: selected ? accent.foreground : 'var(--hub-ink-secondary)',
                        })
                        .on('click', EventModalMessage.ToggledMember({ memberId: member.id }))
                        .children(
                          h.span.class('h-2.5 w-2.5 rounded-full').style({ backgroundColor: accent.dot }),
                          member.displayName
                        )
                    })
                  ),
                  isRecurring &&
                    h.label
                      .class('touch-target inline-flex cursor-pointer items-center gap-3 self-start rounded-lg pr-2')
                      .children(
                        h.input
                          .attr('type', 'checkbox')
                          .disabled(isBusy)
                          .class('h-5 w-5 rounded border-rule-strong accent-action')
                          .checked(model.applyMembersToSeries)
                          .on('change', ({ checked }) => EventModalMessage.ToggledApplyMembersToSeries({ checked })),
                        h.span
                          .class('text-sm font-medium text-ink')
                          .children('Apply members to all occurrences in this series')
                      )
                ),
                h.div.class('flex flex-col gap-1.5').children(
                  h.label
                    .attr('for', 'event-location')
                    .class('text-xs font-medium text-secondary')
                    .children('Location'),
                  h.input
                    .id('event-location')
                    .attr('type', 'text')
                    .attr('placeholder', 'Optional address or room')
                    .disabled(isBusy)
                    .class(inputClass)
                    .value(model.location)
                    .on('input', ({ value }) => EventModalMessage.UpdatedLocation({ value }))
                ),
                h.div.class('flex flex-col gap-1.5').children(
                  h.label
                    .attr('for', 'event-description')
                    .class('text-xs font-medium text-secondary')
                    .children('Notes'),
                  h.textarea
                    .id('event-description')
                    .attr('rows', '3')
                    .attr('placeholder', 'Optional details...')
                    .disabled(isBusy)
                    .class(inputClass)
                    .value(model.description)
                    .on('input', ({ value }) => EventModalMessage.UpdatedDescription({ value }))
                ),
                h.div
                  .class('mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4')
                  .children(
                    isEditing
                      ? model.confirmingDelete
                        ? h.div
                            .class('flex items-center gap-2')
                            .children(
                              h.button
                                .attr('type', 'button')
                                .disabled(isBusy)
                                .class(
                                  'touch-target inline-flex items-center justify-center rounded-lg bg-danger-action px-4 py-2 text-sm font-medium text-on-danger hover:opacity-90 disabled:opacity-40'
                                )
                                .on('click', EventModalMessage.ClickedDeleteConfirm())
                                .children('Confirm Delete'),
                              h.button
                                .attr('type', 'button')
                                .class(
                                  'touch-target inline-flex items-center justify-center rounded-lg border border-rule px-3 py-2 text-sm text-secondary'
                                )
                                .on('click', EventModalMessage.ClickedDeleteCancel())
                                .children('Keep')
                            )
                        : h.button
                            .attr('type', 'button')
                            .disabled(isBusy)
                            .class(
                              'touch-target inline-flex items-center justify-center rounded-lg border border-danger-rule bg-danger-surface px-4 py-2 text-sm font-medium text-danger hover:bg-danger-hover'
                            )
                            .on('click', EventModalMessage.ClickedDeletePrompt())
                            .children('Delete')
                      : h.span(),
                    h.div.class('flex items-center gap-2').children(
                      h.button
                        .attr('type', 'button')
                        .class(
                          'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-paper px-4 py-2 text-sm font-medium text-secondary hover:bg-surface'
                        )
                        .on('click', EventModalMessage.ClickedCancel())
                        .children('Cancel'),
                      h.button
                        .attr('type', 'submit')
                        .disabled(isBusy)
                        .class(
                          'touch-target inline-flex items-center justify-center rounded-lg bg-action px-5 py-2 text-sm font-medium text-on-action hover:bg-action-hover disabled:opacity-40'
                        )
                        .children(isBusy ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Event')
                    )
                  )
              )
          )
      )
  },
})
