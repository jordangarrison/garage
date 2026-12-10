import { Command, Head, Router, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarEvent, TriggerSyncResponse } from '@garage/calendar'
import { EffectiveTheme, ThemePreference } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as HashMap from 'effect/HashMap'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetBootstrap, ListDayNotes, ListEvents, ListSources, TriggerSyncCommand } from '../api.js'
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
import { accentForSource, calendarSourceOptionLabelForId } from '../calendar-source.js'
import { renderAppShell } from '../components/AppShell.js'
import { EventModal, EventModalEvents } from '../components/EventModal.js'
import { renderInkNoteCanvas } from '../components/InkPreview.js'
import { InkScratchpad } from '../components/InkScratchpad.js'
import { renderMemberAvatars } from '../components/MemberAvatars.js'
import { AppRoute, CalendarViewMode } from '../routes.js'
import { HubSettings } from '../rpc.js'
import { ThemeEvents } from '../theme.js'
import { filterEventsByMembers, accentForToken, toggleStringInList, syncSummary } from '../view-helpers.js'

const WEEKDAY_LABELS: ReadonlyArray<string> = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const CalendarPageMessage = UiSchema.TaggedEnum({
  AppearanceChanged: { preference: ThemePreference },
  SelectedView: { view: CalendarViewMode },
  NavigatedPeriod: { delta: Schema.Int },
  ClickedToday: {},
  SelectedDate: { dateIso: Schema.String },
  ToggledMemberFilter: { memberId: Schema.String },
  ClearedMemberFilters: {},
  OpenedNewEvent: { dateIso: Schema.String },
  OpenedEditEvent: { event: CalendarEvent },
  OpenedDrawing: { dateIso: Schema.String },
  ClosedModal: {},
  ClickedSync: {},
  SucceededSync: { result: TriggerSyncResponse },
  FailedSync: { message: Schema.String },
})

const Closed = Schema.TaggedStruct('Closed', {})
const Creating = Schema.TaggedStruct('Creating', { dateIso: Schema.String })
const Editing = Schema.TaggedStruct('Editing', { event: CalendarEvent })
const Drawing = Schema.TaggedStruct('Drawing', { dateIso: Schema.String })
const ModalState = Schema.Union([Closed, Creating, Editing, Drawing])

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

const inclusiveIsoRange = (dates: ReadonlyArray<string>) =>
  Option.zipWith(Arr.head(dates), Arr.last(dates), (startDateIso, endDateIso) => ({
    startDateIso,
    endDateIso,
  })).pipe(Option.getOrUndefined)

const dayNotesRange = (input: {
  readonly view: CalendarViewMode
  readonly anchorDateIso: string
  readonly todayIso: string
}) => {
  if (input.view === 'week') {
    return inclusiveIsoRange(weekDaysIso(input.anchorDateIso))
  }
  if (input.view === 'month') {
    return inclusiveIsoRange(Arr.map(monthGridDays(input), (cell) => cell.dateIso))
  }
  return undefined
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const CalendarPage = Html.component({
  name: 'CalendarPage',
  props: Schema.Struct({
    preference: ThemePreference,
    effectiveTheme: EffectiveTheme,
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
    timezone: Schema.String,
    clockFormat: HubSettings.fields.clockFormat,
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
  events: ThemeEvents,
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
    sources: { query: ListSources, args: () => ({}) },
    dayNotes: {
      query: ListDayNotes,
      args: ({ props }) =>
        dayNotesRange({
          view: props.view,
          anchorDateIso: resolveAnchorDate(props.dateParam, props.todayIso),
          todayIso: props.todayIso,
        }),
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
      AppearanceChanged: ({ preference }) => $.emit(ThemeEvents.PreferenceChanged({ preference })),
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
      OpenedDrawing: ({ dateIso }) => $.evolve({ modal: Drawing.make({ dateIso }) }),
      ClosedModal: () => $.evolve({ modal: Closed.make({}) }),
      ClickedSync: () =>
        $.evolve({ syncStatus: Option.none(), syncError: Option.none() }).run(
          TriggerSyncCommand.make({}).pipe(
            Command.match({
              onSuccess: (result) => CalendarPageMessage.SucceededSync({ result }),
              onFailure: (error) => CalendarPageMessage.FailedSync({ message: error.message }),
            })
          )
        ),
      SucceededSync: ({ result }) =>
        $.evolve({
          syncError: Option.none(),
          syncStatus: Option.some(syncSummary(result)),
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
    const { offsetMinutes, timezone, clockFormat } = h.props
    const time = { offsetMinutes, timezone, clockFormat }
    const view = h.props.view
    const anchorDate = resolveAnchorDate(h.props.dateParam, todayIso)
    const isSyncing = h.isRunning(TriggerSyncCommand)

    const bootstrap = Predicate.isTagged(h.queries.bootstrap, 'Success') ? h.queries.bootstrap.value : undefined
    const members = bootstrap?.members ?? []

    const rawEvents = Match.valueTags(h.queries.events, {
      Initial: () => [],
      Failure: () => [],
      Success: ({ value }) => value,
    })
    const sources = Match.valueTags(h.queries.sources, {
      Initial: () => [],
      Failure: () => [],
      Success: ({ value }) => value,
    })
    const showSourceTags = Arr.length(sources) > 1
    const sourceLabelFor = (event: CalendarEvent) =>
      calendarSourceOptionLabelForId({ sourceId: event.sourceId, sources })
    const compactSourceLabel = (event: CalendarEvent) =>
      Arr.findFirst(sources, (source) => source.id === event.sourceId).pipe(
        Option.map((source) => source.name),
        Option.getOrElse(() => sourceLabelFor(event))
      )
    const daySourceBadge = (event: CalendarEvent) => {
      if (!showSourceTags) {
        return false
      }
      return h.span
        .attr('title', sourceLabelFor(event))
        .class(
          'block max-w-full min-w-0 truncate rounded-full bg-paper px-1.5 py-0.5 text-[10px] font-medium text-secondary'
        )
        .children(compactSourceLabel(event))
    }

    const selectedMemberIds = Arr.filter(model.selectedMemberIds, (id) =>
      Arr.some(members, (member) => member.id === id)
    )
    const filteredEvents = filterEventsByMembers({ events: rawEvents, selectedMemberIds })
    const allSelected = Arr.length(selectedMemberIds) === 0

    const viewSwitchButton = (mode: CalendarViewMode, label: string) =>
      h.button
        .key(mode)
        .attr('type', 'button')
        .attr('aria-pressed', view === mode ? 'true' : 'false')
        .class(
          'touch-target inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium',
          view === mode ? 'bg-action text-on-action' : 'text-secondary hover:bg-surface hover:text-ink'
        )
        .on('click', CalendarPageMessage.SelectedView({ view: mode }))
        .children(label)

    const renderEventChip = (event: CalendarEvent) => {
      const accent = accentForSource({ sourceId: event.sourceId, sources })
      return h.button
        .key(event.id)
        .attr('type', 'button')
        .class(
          'touch-target flex w-full flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left hover:opacity-95'
        )
        .attr('title', showSourceTags ? sourceLabelFor(event) : undefined)
        .style({
          backgroundColor: accent.background,
          borderColor: accent.border,
          borderLeftWidth: '3px',
          borderLeftColor: accent.dot,
          color: accent.foreground,
        })
        .on('click', CalendarPageMessage.OpenedEditEvent({ event }))
        .children(
          h.span.class('line-clamp-2 text-xs font-semibold leading-snug text-ink').children(event.title),
          h.span.class('font-mono-tabular text-[11px] opacity-85').children(formatTimeRange({ event, ...time })),
          renderMemberAvatars({ h, event, members })
        )
    }

    const notes = Predicate.isTagged(h.queries.dayNotes, 'Success') ? h.queries.dayNotes.value : []
    const notesByDate = HashMap.fromIterable(Arr.map(notes, (note) => [note.dateIso, note] as const))

    const drawButton = (dateIso: string, compact: boolean) =>
      h.button
        .attr('type', 'button')
        .attr('aria-label', `Draw on ${dateIso}`)
        .attr('aria-haspopup', 'dialog')
        .class(
          'inline-flex items-center justify-center gap-1 rounded-md text-secondary hover:bg-surface hover:text-ink',
          compact
            ? 'min-h-8 min-w-8 px-1 text-xs'
            : 'touch-target border border-rule bg-canvas px-3 text-sm font-medium'
        )
        .on('click', CalendarPageMessage.OpenedDrawing({ dateIso }))
        .children(
          h.span.attr('aria-hidden', 'true').class('text-base leading-none').children('✎'),
          h.span.class(compact && 'hidden xl:inline').children('Draw')
        )

    const weekDrawingPreview = (dateIso: string) => {
      const note = Option.getOrUndefined(HashMap.get(notesByDate, dateIso))
      if (note === undefined) {
        return undefined
      }
      const hasInk = Arr.isReadonlyArrayNonEmpty(note.strokes)
      const hasText = Str.isNonEmpty(Str.trim(note.text))
      if (!hasInk && !hasText) {
        return undefined
      }
      return h.button
        .attr('type', 'button')
        .attr('aria-label', `Open drawing for ${dateIso}`)
        .attr('aria-haspopup', 'dialog')
        .class(
          'mt-auto flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded border border-rule bg-transparent p-0 text-left'
        )
        .on('click', CalendarPageMessage.OpenedDrawing({ dateIso }))
        .children(
          hasInk && renderInkNoteCanvas({ h, note, effectiveTheme: h.props.effectiveTheme, size: 'month' }),
          hasText && h.span.class('line-clamp-2 break-words px-1.5 py-1 text-xs text-secondary').children(note.text)
        )
    }

    const weekView = () => {
      const days = weekDaysIso(anchorDate)
      return h.div.class('grid grid-cols-1 gap-3 md:grid-cols-7').children(
        Arr.map(days, (dateIso) => {
          const parts = formatDayShort(dateIso)
          const isToday = dateIso === todayIso
          const dayEvents = eventsForDate({ events: filteredEvents, dateIso, ...time })
          return h.section
            .key(dateIso)
            .class('paper-card flex min-h-[220px] flex-col gap-2.5 p-3', isToday && 'ring-2 ring-focus')
            .children(
              h.div.class('flex items-center justify-between gap-2 border-b border-rule pb-2').children(
                h.button
                  .attr('type', 'button')
                  .class(
                    'touch-target flex min-w-0 flex-col items-start justify-center rounded-md text-left hover:underline'
                  )
                  .on('click', CalendarPageMessage.SelectedDate({ dateIso }))
                  .children(
                    h.span
                      .class('font-mono-tabular text-[11px] font-semibold uppercase text-muted')
                      .children(parts.weekday),
                    h.span
                      .class('text-base font-semibold', isToday ? 'text-danger' : 'text-ink')
                      .children(`${parts.month} ${parts.day}`)
                  ),
                h.div
                  .class('flex shrink-0 items-center gap-1')
                  .children(
                    drawButton(dateIso, true),
                    h.button
                      .attr('type', 'button')
                      .attr('aria-label', `New event on ${dateIso}`)
                      .class(
                        'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-canvas px-2.5 text-sm font-medium text-secondary hover:bg-surface'
                      )
                      .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso }))
                      .children('+')
                  )
              ),
              Arr.length(dayEvents) === 0
                ? h.p.class('py-4 text-center text-xs text-muted').children('No events')
                : h.div.class('flex flex-col gap-2').children(Arr.map(dayEvents, renderEventChip)),
              weekDrawingPreview(dateIso)
            )
        })
      )
    }

    const monthView = () => {
      const cells = monthGridDays({ anchorDateIso: anchorDate, todayIso })
      return h.div.class('paper-card overflow-hidden').children(
        h.div
          .class('grid grid-cols-7 border-b border-rule bg-surface')
          .children(
            Arr.map(WEEKDAY_LABELS, (label) =>
              h.div
                .key(label)
                .class('py-2.5 text-center font-mono-tabular text-xs font-semibold uppercase text-secondary')
                .children(label)
            )
          ),
        h.div.class('grid grid-cols-7 divide-x divide-y divide-rule').children(
          Arr.map(cells, (cell) => {
            const dayEvents = eventsForDate({ events: filteredEvents, dateIso: cell.dateIso, ...time })
            const note = Option.getOrUndefined(HashMap.get(notesByDate, cell.dateIso))
            const hasInk = Arr.isReadonlyArrayNonEmpty(note?.strokes ?? [])
            const hasText = Str.isNonEmpty(Str.trim(note?.text ?? ''))
            return h.div
              .key(cell.dateIso)
              .class(
                'flex min-h-[112px] min-w-0 flex-col gap-1.5 p-1 sm:min-h-[132px] sm:p-2',
                cell.inCurrentMonth ? 'bg-paper' : 'bg-canvas'
              )
              .children(
                h.div.class('flex flex-wrap items-center justify-between').children(
                  h.button
                    .attr('type', 'button')
                    .class(
                      'inline-flex min-h-8 min-w-8 items-center justify-center rounded-full font-mono-tabular text-xs font-semibold',
                      cell.isToday ? 'bg-action text-on-action' : 'hover:bg-surface',
                      !cell.isToday && (cell.inCurrentMonth ? 'text-ink' : 'text-muted')
                    )
                    .on('click', CalendarPageMessage.SelectedDate({ dateIso: cell.dateIso }))
                    .children(String(cell.dayOfMonth)),
                  drawButton(cell.dateIso, true),
                  h.button
                    .attr('type', 'button')
                    .attr('aria-label', `Add event on ${cell.dateIso}`)
                    .class(
                      'hidden min-h-8 min-w-8 items-center justify-center rounded-md text-xs text-muted hover:bg-surface hover:text-ink lg:inline-flex'
                    )
                    .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso: cell.dateIso }))
                    .children('+')
                ),
                note !== undefined &&
                  (hasInk || hasText) &&
                  h.div
                    .class('flex flex-col gap-1')
                    .children(
                      hasInk &&
                        h.div
                          .class('overflow-hidden rounded border border-rule')
                          .children(
                            renderInkNoteCanvas({ h, note, effectiveTheme: h.props.effectiveTheme, size: 'month' })
                          ),
                      hasText && h.p.class('line-clamp-2 break-words text-xs text-secondary').children(note.text)
                    ),
                h.div.class('flex flex-col gap-1').children(
                  Arr.map(Arr.take(dayEvents, 3), (event) => {
                    const accent = accentForSource({ sourceId: event.sourceId, sources })
                    return h.button
                      .key(event.id)
                      .attr('type', 'button')
                      .attr(
                        'title',
                        showSourceTags
                          ? calendarSourceOptionLabelForId({ sourceId: event.sourceId, sources })
                          : undefined
                      )
                      .class(
                        'touch-target flex w-full min-w-0 flex-col items-start justify-center gap-0.5 rounded-md border px-1 py-1 text-left text-xs font-medium sm:px-2'
                      )
                      .style({
                        backgroundColor: accent.background,
                        borderColor: accent.border,
                        borderLeftWidth: '3px',
                        borderLeftColor: accent.dot,
                        color: accent.foreground,
                      })
                      .on('click', CalendarPageMessage.OpenedEditEvent({ event }))
                      .children(
                        h.span.class('max-w-full truncate').children(event.title),
                        renderMemberAvatars({ h, event, members })
                      )
                  }),
                  Arr.length(dayEvents) > 3 &&
                    h.button
                      .attr('type', 'button')
                      .class('touch-target px-1 text-left font-mono-tabular text-[11px] text-muted hover:underline')
                      .on('click', CalendarPageMessage.SelectedDate({ dateIso: cell.dateIso }))
                      .children(`+${String(Arr.length(dayEvents) - 3)} more`)
                )
              )
          })
        )
      )
    }

    const dayView = () => {
      const dayEvents = eventsForDate({ events: filteredEvents, dateIso: anchorDate, ...time })
      return h.div.class('grid grid-cols-1 gap-6 lg:grid-cols-12').children(
        h.section
          .class('paper-card flex flex-col gap-4 p-5 lg:col-span-7')
          .attr('aria-label', `Schedule for ${anchorDate}`)
          .children(
            h.div.class('flex flex-wrap items-center justify-between gap-3').children(
              h.h2.class('text-base font-semibold text-ink').children('Day Timeline'),
              h.div.class('flex flex-wrap items-center gap-2').children(
                drawButton(anchorDate, false),
                h.button
                  .attr('type', 'button')
                  .class(
                    'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-canvas px-4 py-2 text-xs font-medium text-ink hover:bg-surface'
                  )
                  .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso: anchorDate }))
                  .children('+ Add to this day')
              )
            ),
            Arr.length(dayEvents) === 0
              ? h.div
                  .class('paper-inset p-6 text-center text-sm text-secondary')
                  .children('Nothing scheduled for this day.')
              : h.ul.class('flex flex-col gap-3').children(
                  Arr.map(dayEvents, (event) => {
                    const accent = accentForSource({ sourceId: event.sourceId, sources })
                    return h.li.key(event.id).children(
                      h.button
                        .attr('type', 'button')
                        .class(
                          'touch-target flex w-full flex-col gap-1.5 rounded-xl border border-rule bg-canvas p-4 text-left hover:border-rule-strong hover:bg-paper'
                        )
                        .style({ borderLeftWidth: '4px', borderLeftColor: accent.dot })
                        .on('click', CalendarPageMessage.OpenedEditEvent({ event }))
                        .children(
                          h.div
                            .class('flex flex-wrap items-center justify-between gap-2')
                            .children(
                              h.span.class('text-base font-semibold text-ink').children(event.title),
                              h.span
                                .class('flex min-w-0 max-w-full flex-wrap items-center gap-2')
                                .children(
                                  daySourceBadge(event),
                                  h.span
                                    .class('font-mono-tabular text-xs text-secondary')
                                    .children(formatTimeRange({ event, ...time }))
                                )
                            ),
                          Str.isNonEmpty(event.location) &&
                            h.span.class('text-xs text-muted').children(`Location: ${event.location}`),
                          Str.isNonEmpty(event.description) &&
                            h.p.class('text-sm text-secondary').children(event.description),
                          renderMemberAvatars({ h, event, members })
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
              effectiveTheme: h.props.effectiveTheme,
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
      Drawing: ({ dateIso }) =>
        h.dialog
          .modal(true)
          .attr('aria-label', `Draw on Day: ${dateIso}`)
          .class(
            'paper-card m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto backdrop:bg-scrim/50'
          )
          .on('cancel', CalendarPageMessage.ClosedModal())
          .children(
            h.div
              .class('flex justify-end border-b border-rule px-4')
              .children(
                h.button
                  .attr('type', 'button')
                  .attr('autofocus', '')
                  .class('touch-target px-2 text-sm font-medium text-secondary hover:text-ink')
                  .on('click', CalendarPageMessage.ClosedModal())
                  .children('Close')
              ),
            InkScratchpad(h, {
              key: `drawing-${dateIso}`,
              props: { dateIso, heading: 'Draw on Day', compact: true, effectiveTheme: h.props.effectiveTheme },
            })
          ),
      Creating: ({ dateIso }) =>
        EventModal(h, {
          key: `create-${dateIso}`,
          props: {
            event: Option.none(),
            defaultDateIso: dateIso,
            offsetMinutes,
            timezone,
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
            timezone,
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
                'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-paper px-3.5 text-sm font-medium text-ink hover:bg-surface'
              )
              .on('click', CalendarPageMessage.NavigatedPeriod({ delta: -1 }))
              .children('Prev'),
            h.button
              .attr('type', 'button')
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-canvas px-4 text-sm font-medium text-ink hover:bg-surface'
              )
              .on('click', CalendarPageMessage.ClickedToday())
              .children('Today'),
            h.button
              .attr('type', 'button')
              .attr('aria-label', 'Next period')
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-paper px-3.5 text-sm font-medium text-ink hover:bg-surface'
              )
              .on('click', CalendarPageMessage.NavigatedPeriod({ delta: 1 }))
              .children('Next'),
            h.h1
              .class('ml-1 text-lg font-semibold tracking-tight text-ink sm:text-xl')
              .children(periodTitle(view, anchorDate))
          ),
          h.div.class('flex flex-wrap items-center gap-2').children(
            h.div
              .attr('role', 'group')
              .attr('aria-label', 'Calendar view')
              .class('inline-flex rounded-xl border border-rule bg-canvas p-1')
              .children(
                viewSwitchButton('week', 'Week'),
                viewSwitchButton('month', 'Month'),
                viewSwitchButton('day', 'Day')
              ),
            h.button
              .attr('type', 'button')
              .disabled(isSyncing)
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl border border-rule bg-paper px-4 py-2 text-sm font-medium text-ink hover:bg-surface disabled:opacity-50'
              )
              .on('click', CalendarPageMessage.ClickedSync())
              .children(isSyncing ? 'Syncing...' : 'Sync'),
            h.button
              .attr('type', 'button')
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl bg-action px-4 py-2 text-sm font-medium text-on-action hover:bg-action-hover'
              )
              .on('click', CalendarPageMessage.OpenedNewEvent({ dateIso: anchorDate }))
              .children('+ New Event')
          )
        ),
        h.div.class('flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3').children(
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
                    ? 'border-action bg-action text-on-action'
                    : 'border-rule bg-paper text-secondary hover:bg-surface'
                )
                .on('click', CalendarPageMessage.ClearedMemberFilters())
                .children('All Members'),
              Arr.map(members, (member) => {
                const active = Arr.contains(model.selectedMemberIds, member.id)
                const accent = accentForToken(member.colorToken)
                return h.button
                  .key(member.id)
                  .attr('type', 'button')
                  .attr('aria-pressed', active ? 'true' : 'false')
                  .class(
                    'touch-target inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium'
                  )
                  .style({
                    backgroundColor: active ? accent.background : 'var(--hub-paper)',
                    borderColor: active ? accent.dot : 'var(--hub-border)',
                    color: active ? accent.foreground : 'var(--hub-ink-secondary)',
                  })
                  .on('click', CalendarPageMessage.ToggledMemberFilter({ memberId: member.id }))
                  .children(
                    h.span.class('h-2.5 w-2.5 rounded-full').style({ backgroundColor: accent.dot }),
                    member.displayName
                  )
              })
            ),
          Option.match(model.syncError, {
            onSome: (err) => h.span.attr('role', 'alert').class('text-xs font-medium text-danger').children(err),
            onNone: () =>
              Option.match(model.syncStatus, {
                onSome: (status) =>
                  h.span
                    .attr('role', 'status')
                    .class('font-mono-tabular text-xs font-medium text-success')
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
      hubTitle: Option.fromNullishOr(bootstrap?.settings.hubTitle),
      subtitle: 'Family Calendar',
      preference: h.props.preference,
      changeTheme: (preference) => CalendarPageMessage.AppearanceChanged({ preference }),
      content,
    })
  },
})
