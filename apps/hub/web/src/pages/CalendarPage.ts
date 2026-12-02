import { Command, Head, Router, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarEvent, TriggerSyncResponse } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CalendarEventsTag, CalendarSourcesTag, GetBootstrap, HubApi, ListEvents } from '../api.js'
import {
  addDaysIso,
  addMonthsIso,
  dateRangeForView,
  eventsForDate,
  formatDayLong,
  formatDayShort,
  formatMonthYear,
  formatTimeRange,
  formatWeekRangeTitle,
  monthGridDays,
  parseDateIso,
  weekDaysIso,
} from '../calendar-math.js'
import { renderAppShell } from '../components/AppShell.js'
import { EventModal, EventModalEvents } from '../components/EventModal.js'
import { InkScratchpad } from '../components/InkScratchpad.js'
import { AppRoute, CalendarViewMode } from '../routes.js'
import {
  filterEventsByMembers,
  memberAccentForToken,
  primaryAccentForEvent,
  resolveEventMembers,
  toggleStringInList,
} from '../view-helpers.js'

const WEEKDAY_LABELS: ReadonlyArray<string> = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const CalendarPageMessage = UiSchema.TaggedEnum({
  SelectedView: { view: CalendarViewMode },
  NavigatedPeriod: { delta: Schema.Int },
  ClickedToday: {},
  SelectedDate: { dateIso: Schema.String },
  ToggledMemberFilter: { memberId: Schema.String },
  ClearedMemberFilters: {},
  OpenedNewEvent: { dateIso: Schema.String },
  OpenedEditEvent: { event: CalendarEvent },
  ClosedModal: {},
  ClickedSync: {},
  SucceededSync: { result: TriggerSyncResponse },
  FailedSync: { message: Schema.String },
})

export class TriggerSyncCommand extends Command.Service<TriggerSyncCommand>()('hub/TriggerSync', {
  args: {},
  success: CalendarPageMessage,
  mode: 'switch',
  invalidates: () => [CalendarEventsTag, CalendarSourcesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return () =>
        api.triggerSync().pipe(
          Effect.match({
            onSuccess: (result) => CalendarPageMessage.SucceededSync({ result }),
            onFailure: (error) => CalendarPageMessage.FailedSync({ message: error.message }),
          })
        )
    })
  )
}

const Closed = Schema.TaggedStruct('Closed', {})
const Creating = Schema.TaggedStruct('Creating', { dateIso: Schema.String })
const Editing = Schema.TaggedStruct('Editing', { event: CalendarEvent })
const ModalState = Schema.Union([Closed, Creating, Editing])

const resolveAnchorDate = (dateParam: Option.Option<string>, todayIso: string): string =>
  dateParam.pipe(
    Option.filter((value) => Option.isSome(parseDateIso(value))),
    Option.getOrElse(() => todayIso)
  )

const shiftAnchor = (view: CalendarViewMode, anchorDateIso: string, delta: number): string => {
  if (view === 'day') {
    return addDaysIso({ dateIso: anchorDateIso, deltaDays: delta })
  }
  if (view === 'week') {
    return addDaysIso({ dateIso: anchorDateIso, deltaDays: delta * 7 })
  }
  return addMonthsIso({ dateIso: anchorDateIso, deltaMonths: delta })
}

const periodTitle = (view: CalendarViewMode, anchorDateIso: string): string => {
  if (view === 'day') {
    return formatDayLong(anchorDateIso)
  }
  if (view === 'week') {
    return formatWeekRangeTitle(anchorDateIso)
  }
  return formatMonthYear(anchorDateIso)
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const CalendarPage = Html.component({
  name: 'CalendarPage',
  props: Schema.Struct({
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
    view: CalendarViewMode,
    dateParam: Schema.Option(Schema.String),
  }),
  model: Schema.Struct({
    selectedMemberIds: Schema.Array(Schema.String),
    modal: ModalState,
    syncStatus: Schema.Option(Schema.String),
    syncError: Schema.Option(Schema.String),
  }),
  message: CalendarPageMessage,
  queries: {
    bootstrap: {
      query: GetBootstrap,
      args: () => ({}),
    },
    events: {
      query: ListEvents,
      args: ({ props }) =>
        dateRangeForView({ view: props.view, anchorDateIso: resolveAnchorDate(props.dateParam, props.todayIso) }),
    },
  },
}).make({
  init: () => ({
    selectedMemberIds: [],
    modal: Closed.make({}),
    syncStatus: Option.none(),
    syncError: Option.none(),
  }),
  update: ($, message) => {
    const anchorDate = resolveAnchorDate($.props.dateParam, $.props.todayIso)
    return CalendarPageMessage.match(message, {
      SelectedView: ({ view }) =>
        $.run(Router.replace(AppRoute, AppRoute.Calendar({ search: { view, date: anchorDate } })).pipe(Command.asNoop)),
      NavigatedPeriod: ({ delta }) => {
        const nextDate = shiftAnchor($.props.view, anchorDate, delta)
        return $.run(
          Router.replace(AppRoute, AppRoute.Calendar({ search: { view: $.props.view, date: nextDate } })).pipe(
            Command.asNoop
          )
        )
      },
      ClickedToday: () =>
        $.run(
          Router.replace(AppRoute, AppRoute.Calendar({ search: { view: $.props.view, date: $.props.todayIso } })).pipe(
            Command.asNoop
          )
        ),
      SelectedDate: ({ dateIso }) =>
        $.run(
          Router.replace(AppRoute, AppRoute.Calendar({ search: { view: 'day', date: dateIso } })).pipe(Command.asNoop)
        ),
      ToggledMemberFilter: ({ memberId }) =>
        $.evolve({ selectedMemberIds: (ids) => toggleStringInList({ items: ids, target: memberId }) }),
      ClearedMemberFilters: () => $.evolve({ selectedMemberIds: [] }),
      OpenedNewEvent: ({ dateIso }) => $.evolve({ modal: Creating.make({ dateIso }) }),
      OpenedEditEvent: ({ event }) => $.evolve({ modal: Editing.make({ event }) }),
      ClosedModal: () => $.evolve({ modal: Closed.make({}) }),
      ClickedSync: () =>
        $.evolve({ syncStatus: Option.none(), syncError: Option.none() }).run(TriggerSyncCommand.make({})),
      SucceededSync: ({ result }) =>
        $.evolve({
          syncError: Option.none(),
          syncStatus: Option.some(
            `Synced ${String(result.syncedSources)} ${result.syncedSources === 1 ? 'source' : 'sources'}${
              result.skippedSources > 0 ? ` (${String(result.skippedSources)} skipped)` : ''
            }`
          ),
        }),
      FailedSync: ({ message: errorMessage }) =>
        $.evolve({
          syncStatus: Option.none(),
          syncError: Option.some(errorMessage),
        }),
    })
  },
  head: () => [Head.title('Calendar')],
  view: (h, model) => {
    const todayIso = h.props.todayIso
    const offsetMinutes = h.props.offsetMinutes
    const view = h.props.view
    const anchorDate = resolveAnchorDate(h.props.dateParam, todayIso)
    const isSyncing = h.isRunning(TriggerSyncCommand)

    const members = Match.valueTags(h.queries.bootstrap, {
      Initial: () => [],
      Failure: () => [],
      Success: ({ value }) => value.members,
    })

    const rawEvents = Match.valueTags(h.queries.events, {
      Initial: () => [],
      Failure: () => [],
      Success: ({ value }) => value,
    })

    const filteredEvents = filterEventsByMembers({ events: rawEvents, selectedMemberIds: model.selectedMemberIds })
    const allSelected = Arr.length(model.selectedMemberIds) === 0

    const viewSwitchButton = (mode: CalendarViewMode, label: string) =>
      h.button
        .key(mode)
        .attr('type', 'button')
        .attr('aria-pressed', view === mode ? 'true' : 'false')
        .class(
          'touch-target inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium',
          view === mode ? 'bg-[#18181B] text-[#FAF8F5]' : 'text-[#52525B] hover:bg-[#F3EFE8] hover:text-[#18181B]'
        )
        .on('click', CalendarPageMessage.SelectedView({ view: mode }))
        .children(label)

    const renderEventChip = (event: CalendarEvent) => {
      const accent = primaryAccentForEvent({ event, members })
      return h.button
        .key(event.id)
        .attr('type', 'button')
        .class(
          'touch-target flex w-full flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left hover:opacity-95'
        )
        .style({
          backgroundColor: accent.badgeBg,
          borderColor: accent.borderHex,
          borderLeftWidth: '3px',
          borderLeftColor: accent.dotHex,
          color: accent.badgeText,
        })
        .on('click', CalendarPageMessage.OpenedEditEvent({ event }))
        .children(
          h.span.class('line-clamp-2 text-xs font-semibold leading-snug text-[#18181B]').children(event.title),
          h.span.class('font-mono-tabular text-[11px] opacity-85').children(formatTimeRange({ event, offsetMinutes }))
        )
    }

    const weekView = () => {
      const days = weekDaysIso(anchorDate)
      return h.div.class('grid grid-cols-1 gap-3 md:grid-cols-7').children(
        Arr.map(days, (dateIso) => {
          const parts = formatDayShort(dateIso)
          const isToday = dateIso === todayIso
          const dayEvents = eventsForDate({ events: filteredEvents, dateIso, offsetMinutes })
          return h.section
            .key(dateIso)
            .class('paper-card flex min-h-[220px] flex-col gap-2.5 p-3', isToday && 'ring-2 ring-[#18181B]')
            .children(
              h.div.class('flex items-center justify-between gap-2 border-b border-[#E7E2D8] pb-2').children(
                h.button
                  .attr('type', 'button')
                  .class('touch-target flex flex-col items-start justify-center rounded-md text-left hover:underline')
                  .on('click', CalendarPageMessage.SelectedDate({ dateIso }))
                  .children(
                    h.span
                      .class('font-mono-tabular text-[11px] font-semibold uppercase text-[#71717A]')
                      .children(parts.weekday),
                    h.span
                      .class('text-base font-semibold', isToday ? 'text-[#C25E3E]' : 'text-[#18181B]')
                      .children(`${parts.month} ${parts.day}`)
                  ),
                h.button
                  .attr('type', 'button')
                  .attr('aria-label', `New event on ${dateIso}`)
                  .class(
                    'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FAF8F5] px-2.5 text-sm font-medium text-[#52525B] hover:bg-[#F3EFE8]'
                  )
                  .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso }))
                  .children('+')
              ),
              Arr.length(dayEvents) === 0
                ? h.p.class('py-4 text-center text-xs text-[#71717A]').children('No events')
                : h.div.class('flex flex-col gap-2').children(Arr.map(dayEvents, renderEventChip))
            )
        })
      )
    }

    const monthView = () => {
      const cells = monthGridDays({ anchorDateIso: anchorDate, todayIso })
      return h.div.class('paper-card overflow-hidden').children(
        h.div
          .class('grid grid-cols-7 border-b border-[#E7E2D8] bg-[#F3EFE8]')
          .children(
            Arr.map(WEEKDAY_LABELS, (label) =>
              h.div
                .key(label)
                .class('px-2 py-2.5 text-center font-mono-tabular text-xs font-semibold uppercase text-[#52525B]')
                .children(label)
            )
          ),
        h.div.class('grid grid-cols-7 divide-x divide-y divide-[#E7E2D8]').children(
          Arr.map(cells, (cell) => {
            const dayEvents = eventsForDate({ events: filteredEvents, dateIso: cell.dateIso, offsetMinutes })
            return h.div
              .key(cell.dateIso)
              .class(
                'flex min-h-[112px] flex-col gap-1.5 p-1.5 sm:min-h-[132px] sm:p-2',
                cell.inCurrentMonth ? 'bg-[#FFFFFF]' : 'bg-[#FAF8F5] opacity-65'
              )
              .children(
                h.div.class('flex items-center justify-between gap-1').children(
                  h.button
                    .attr('type', 'button')
                    .class(
                      'touch-target inline-flex items-center justify-center rounded-full px-2 font-mono-tabular text-xs font-semibold',
                      cell.isToday ? 'bg-[#18181B] text-[#FAF8F5]' : 'text-[#18181B] hover:bg-[#F3EFE8]'
                    )
                    .on('click', CalendarPageMessage.SelectedDate({ dateIso: cell.dateIso }))
                    .children(String(cell.dayOfMonth)),
                  h.button
                    .attr('type', 'button')
                    .attr('aria-label', `Add event on ${cell.dateIso}`)
                    .class(
                      'touch-target hidden items-center justify-center rounded-md text-xs text-[#71717A] hover:bg-[#F3EFE8] hover:text-[#18181B] sm:inline-flex'
                    )
                    .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso: cell.dateIso }))
                    .children('+')
                ),
                h.div.class('flex flex-col gap-1').children(
                  Arr.map(Arr.take(dayEvents, 3), (event) => {
                    const accent = primaryAccentForEvent({ event, members })
                    return h.button
                      .key(event.id)
                      .attr('type', 'button')
                      .class(
                        'touch-target flex w-full items-center gap-1.5 truncate rounded-md border px-2 py-1 text-left text-xs font-medium'
                      )
                      .style({
                        backgroundColor: accent.badgeBg,
                        borderColor: accent.borderHex,
                        color: accent.badgeText,
                      })
                      .on('click', CalendarPageMessage.OpenedEditEvent({ event }))
                      .children(
                        h.span.class('h-2 w-2 shrink-0 rounded-full').style({ backgroundColor: accent.dotHex }),
                        h.span.class('truncate').children(event.title)
                      )
                  }),
                  Arr.length(dayEvents) > 3 &&
                    h.button
                      .attr('type', 'button')
                      .class('touch-target px-1 text-left font-mono-tabular text-[11px] text-[#71717A] hover:underline')
                      .on('click', CalendarPageMessage.SelectedDate({ dateIso: cell.dateIso }))
                      .children(`+${String(Arr.length(dayEvents) - 3)} more`)
                )
              )
          })
        )
      )
    }

    const dayView = () => {
      const dayEvents = eventsForDate({ events: filteredEvents, dateIso: anchorDate, offsetMinutes })
      return h.div.class('grid grid-cols-1 gap-6 lg:grid-cols-12').children(
        h.section
          .class('paper-card flex flex-col gap-4 p-5 lg:col-span-7')
          .attr('aria-label', `Schedule for ${anchorDate}`)
          .children(
            h.div.class('flex items-center justify-between gap-3').children(
              h.h2.class('text-base font-semibold text-[#18181B]').children('Day Timeline'),
              h.button
                .attr('type', 'button')
                .class(
                  'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FAF8F5] px-4 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F3EFE8]'
                )
                .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso: anchorDate }))
                .children('+ Add to this day')
            ),
            Arr.length(dayEvents) === 0
              ? h.div
                  .class('paper-inset p-6 text-center text-sm text-[#71717A]')
                  .children('Nothing scheduled for this day.')
              : h.ul.class('flex flex-col gap-3').children(
                  Arr.map(dayEvents, (event) => {
                    const accent = primaryAccentForEvent({ event, members })
                    const eventMembers = resolveEventMembers({ event, members })
                    return h.li.key(event.id).children(
                      h.button
                        .attr('type', 'button')
                        .class(
                          'touch-target flex w-full flex-col gap-1.5 rounded-xl border border-[#E7E2D8] bg-[#FAF8F5] p-4 text-left hover:border-[#D3CAB9] hover:bg-[#FFFFFF]'
                        )
                        .style({ borderLeftWidth: '4px', borderLeftColor: accent.dotHex })
                        .on('click', CalendarPageMessage.OpenedEditEvent({ event }))
                        .children(
                          h.div
                            .class('flex flex-wrap items-center justify-between gap-2')
                            .children(
                              h.span.class('text-base font-semibold text-[#18181B]').children(event.title),
                              h.span
                                .class('font-mono-tabular text-xs text-[#52525B]')
                                .children(formatTimeRange({ event, offsetMinutes }))
                            ),
                          Str.isNonEmpty(event.location) &&
                            h.span.class('text-xs text-[#71717A]').children(`Location: ${event.location}`),
                          Str.isNonEmpty(event.description) &&
                            h.p.class('text-sm text-[#52525B]').children(event.description),
                          Arr.length(eventMembers) > 0 &&
                            h.div.class('mt-1 flex flex-wrap gap-1.5').children(
                              Arr.map(eventMembers, (member) => {
                                const memberAccent = memberAccentForToken(member.colorToken)
                                return h.span
                                  .key(member.id)
                                  .class('rounded-full px-2.5 py-0.5 text-xs font-medium')
                                  .style({
                                    backgroundColor: memberAccent.badgeBg,
                                    color: memberAccent.badgeText,
                                  })
                                  .children(member.displayName)
                              })
                            )
                        )
                    )
                  })
                )
          ),
        h.div.class('lg:col-span-5').children(
          InkScratchpad(h, {
            key: anchorDate,
            props: {
              dateIso: anchorDate,
              heading: 'Day Ink Scratchpad',
              compact: false,
            },
          })
        )
      )
    }

    const activeViewNode = Match.value(view).pipe(
      Match.when('week', weekView),
      Match.when('month', monthView),
      Match.when('day', dayView),
      Match.exhaustive
    )

    const modalNode = Match.valueTags(model.modal, {
      Closed: () => undefined,
      Creating: ({ dateIso }) =>
        EventModal(h, {
          key: `create-${dateIso}`,
          props: {
            event: Option.none(),
            defaultDateIso: dateIso,
            offsetMinutes,
            members,
          },
          onEmit: (event) =>
            EventModalEvents.match(event, {
              Closed: () => CalendarPageMessage.ClosedModal(),
              Saved: () => CalendarPageMessage.ClosedModal(),
              Deleted: () => CalendarPageMessage.ClosedModal(),
            }),
        }),
      Editing: ({ event: existing }) =>
        EventModal(h, {
          key: `edit-${existing.id}`,
          props: {
            event: Option.some(existing),
            defaultDateIso: anchorDate,
            offsetMinutes,
            members,
          },
          onEmit: (event) =>
            EventModalEvents.match(event, {
              Closed: () => CalendarPageMessage.ClosedModal(),
              Saved: () => CalendarPageMessage.ClosedModal(),
              Deleted: () => CalendarPageMessage.ClosedModal(),
            }),
        }),
    })

    const content = h.div.class('flex flex-col gap-5').children(
      h.section.class('paper-card flex flex-col gap-4 p-4 sm:p-5').children(
        h.div.class('flex flex-wrap items-center justify-between gap-3').children(
          h.div.class('flex flex-wrap items-center gap-2').children(
            h.button
              .attr('type', 'button')
              .attr('aria-label', 'Previous period')
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-3.5 text-sm font-medium text-[#18181B] hover:bg-[#F3EFE8]'
              )
              .on('click', CalendarPageMessage.NavigatedPeriod({ delta: -1 }))
              .children('Prev'),
            h.button
              .attr('type', 'button')
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FAF8F5] px-4 text-sm font-medium text-[#18181B] hover:bg-[#F3EFE8]'
              )
              .on('click', CalendarPageMessage.ClickedToday())
              .children('Today'),
            h.button
              .attr('type', 'button')
              .attr('aria-label', 'Next period')
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-3.5 text-sm font-medium text-[#18181B] hover:bg-[#F3EFE8]'
              )
              .on('click', CalendarPageMessage.NavigatedPeriod({ delta: 1 }))
              .children('Next'),
            h.h1
              .class('ml-1 text-lg font-semibold tracking-tight text-[#18181B] sm:text-xl')
              .children(periodTitle(view, anchorDate))
          ),
          h.div.class('flex flex-wrap items-center gap-2').children(
            h.div
              .attr('role', 'group')
              .attr('aria-label', 'Calendar view')
              .class('inline-flex rounded-xl border border-[#E7E2D8] bg-[#FAF8F5] p-1')
              .children(
                viewSwitchButton('week', 'Week'),
                viewSwitchButton('month', 'Month'),
                viewSwitchButton('day', 'Day')
              ),
            h.button
              .attr('type', 'button')
              .disabled(isSyncing)
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl border border-[#E7E2D8] bg-[#FFFFFF] px-4 py-2 text-sm font-medium text-[#18181B] hover:bg-[#F3EFE8] disabled:opacity-50'
              )
              .on('click', CalendarPageMessage.ClickedSync())
              .children(isSyncing ? 'Syncing...' : 'Sync'),
            h.button
              .attr('type', 'button')
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl bg-[#18181B] px-4 py-2 text-sm font-medium text-[#FAF8F5] hover:bg-[#27272A]'
              )
              .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso: anchorDate }))
              .children('+ New Event')
          )
        ),
        h.div.class('flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] pt-3').children(
          h.div
            .attr('role', 'group')
            .attr('aria-label', 'Filter by member')
            .class('flex flex-wrap items-center gap-2')
            .children(
              h.button
                .attr('type', 'button')
                .attr('aria-pressed', allSelected ? 'true' : 'false')
                .class(
                  'touch-target inline-flex items-center justify-center rounded-full border px-4 py-1.5 text-sm font-medium',
                  allSelected
                    ? 'border-[#18181B] bg-[#18181B] text-[#FAF8F5]'
                    : 'border-[#E7E2D8] bg-[#FFFFFF] text-[#52525B] hover:bg-[#F3EFE8]'
                )
                .on('click', CalendarPageMessage.ClearedMemberFilters())
                .children('All Members'),
              Arr.map(members, (member) => {
                const active = Arr.contains(model.selectedMemberIds, member.id)
                const accent = memberAccentForToken(member.colorToken)
                return h.button
                  .key(member.id)
                  .attr('type', 'button')
                  .attr('aria-pressed', active ? 'true' : 'false')
                  .class(
                    'touch-target inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium'
                  )
                  .style({
                    backgroundColor: active ? accent.badgeBg : '#FFFFFF',
                    borderColor: active ? accent.dotHex : '#E7E2D8',
                    color: active ? accent.badgeText : '#52525B',
                  })
                  .on('click', CalendarPageMessage.ToggledMemberFilter({ memberId: member.id }))
                  .children(
                    h.span.class('h-2.5 w-2.5 rounded-full').style({ backgroundColor: accent.dotHex }),
                    member.displayName
                  )
              })
            ),
          Option.match(model.syncError, {
            onSome: (err) => h.span.attr('role', 'alert').class('text-xs font-medium text-[#C25E3E]').children(err),
            onNone: () =>
              Option.match(model.syncStatus, {
                onSome: (status) =>
                  h.span
                    .attr('role', 'status')
                    .class('font-mono-tabular text-xs font-medium text-[#4D7C5D]')
                    .children(status),
                onNone: () => false,
              }),
          })
        )
      ),
      activeViewNode,
      modalNode
    )

    return renderAppShell({
      h,
      active: 'calendar',
      subtitle: 'Family Calendar',
      content,
    })
  },
})
