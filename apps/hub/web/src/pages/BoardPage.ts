import { Command, Head, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarEvent } from '@garage/calendar'
import { Checklist } from '@garage/checklists'
import { EffectiveTheme, paletteLabels, screenColorSwatches, ThemePreset } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as HashMap from 'effect/HashMap'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import {
  GetBootstrap,
  ListChecklists,
  ListDayNotes,
  ListEvents,
  ListSources,
  UpdateHubSettingsCommand,
} from '../api.js'
import {
  MILLIS_PER_DAY,
  addDaysIso,
  eventsForDate,
  formatClock,
  formatDayLong,
  formatDayShort,
  formatTimeRange,
  mondayOfWeek,
  nextDaysIso,
  offsetMinutesForTimezone,
  utcMidnightMs,
  weekdayIndexIso,
} from '../calendar-math.js'
import { accentForSource } from '../calendar-source.js'
import { ChecklistCard } from '../components/ChecklistCard.js'
import { ChecklistEditor } from '../components/ChecklistEditor.js'
import { EventModal } from '../components/EventModal.js'
import { InkPreview, renderInkNoteCanvas } from '../components/InkPreview.js'
import { InkScratchpad } from '../components/InkScratchpad.js'
import { renderMemberAvatars } from '../components/MemberAvatars.js'
import { defaultHubSettings } from '../rpc.js'

const BoardSection = UiSchema.TaggedEnum({
  Today: {},
  Upcoming: { dateIso: Schema.String },
  Drawing: { dateIso: Schema.String },
  Note: {},
  Reminders: { checklistId: Schema.NullOr(Schema.String) },
  Colors: {},
})

const BoardEditor = UiSchema.TaggedEnum({
  Event: { dateIso: Schema.String, event: Schema.Option(CalendarEvent) },
  Checklist: { checklist: Schema.Option(Checklist) },
})

export const BoardPageMessage = UiSchema.TaggedEnum({
  ToggledHighContrast: {},
  LoadedEinkDefault: { enabled: Schema.Boolean },
  AwaitingSettings: {},
  OpenedSection: { section: BoardSection },
  ClosedSection: {},
  OpenedEditor: { editor: BoardEditor },
  ClosedEditor: {},
  PickedColor: { preset: ThemePreset },
  SavedColor: {},
  FailedColor: {},
})

const boardRange = (todayIso: string) => {
  const startAtMs = Option.getOrElse(utcMidnightMs(addDaysIso({ dateIso: todayIso, deltaDays: -1 })), () => 0)
  return { startAtMs, endAtMs: startAtMs + 10 * MILLIS_PER_DAY }
}

const upcomingDatesFor = (todayIso: string) =>
  nextDaysIso({ startDateIso: addDaysIso({ dateIso: todayIso, deltaDays: 1 }), count: 7 })

const upcomingNoteRange = (todayIso: string) => {
  const dates = upcomingDatesFor(todayIso)
  return Option.zipWith(Arr.head(dates), Arr.last(dates), (firstUpcomingIso, lastUpcomingIso) => ({
    startDateIso: firstUpcomingIso,
    endDateIso: lastUpcomingIso,
  })).pipe(Option.getOrUndefined)
}

const previewItems = <A>(items: ReadonlyArray<A>, limit: number) => ({
  items: Arr.take(items, limit),
  hiddenCount: Math.max(0, items.length - limit),
})

const triggerClass = 'cursor-pointer text-left hover:border-rule-strong hover:bg-surface'
const secondaryButton = 'touch-target rounded-lg border border-rule-strong bg-paper px-3 font-semibold hover:bg-surface'
const primaryButton = 'touch-target rounded-lg bg-action px-4 font-semibold text-on-action hover:bg-action-hover'
const boardColorSwatches = [
  { preset: 'system', color: 'linear-gradient(135deg, #FAF8F5 50%, #141416 50%)' } as const,
  ...screenColorSwatches,
]

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const BoardPage = Html.component({
  name: 'BoardPage',
  props: Schema.Struct({
    nowMs: Schema.Finite,
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
    timezone: Schema.String,
    effectiveTheme: EffectiveTheme,
  }),
  model: Schema.Struct({
    highContrast: Schema.Boolean,
    defaultEink: Schema.Boolean,
    expanded: Schema.Option(BoardSection),
    editor: Schema.Option(BoardEditor),
    colorFailed: Schema.Boolean,
  }),
  message: BoardPageMessage,
  queries: {
    bootstrap: {
      query: GetBootstrap,
      args: () => ({}),
      onChange: (result) =>
        Predicate.isTagged(result, 'Success')
          ? BoardPageMessage.LoadedEinkDefault({ enabled: result.value.settings.defaultEink })
          : BoardPageMessage.AwaitingSettings(),
    },
    events: { query: ListEvents, args: ({ props }) => boardRange(props.todayIso) },
    dayNotes: { query: ListDayNotes, args: ({ props }) => upcomingNoteRange(props.todayIso) },
    sources: { query: ListSources, args: () => ({}) },
    checklists: {
      query: ListChecklists,
      args: ({ queries }) =>
        Predicate.isTagged(queries.bootstrap, 'Success') && queries.bootstrap.value.settings.showRemindersOnBoard
          ? {}
          : undefined,
    },
  },
}).make({
  init: () => ({
    highContrast: defaultHubSettings.defaultEink,
    defaultEink: defaultHubSettings.defaultEink,
    expanded: Option.none(),
    editor: Option.none(),
    colorFailed: false,
  }),
  update: ($, message) =>
    BoardPageMessage.match(message, {
      ToggledHighContrast: () => $.evolve({ highContrast: !$.model.highContrast }),
      LoadedEinkDefault: ({ enabled }) =>
        enabled === $.model.defaultEink ? $.model : $.evolve({ defaultEink: enabled, highContrast: enabled }),
      AwaitingSettings: () => $.model,
      OpenedSection: ({ section }) => $.evolve({ expanded: Option.some(section), colorFailed: false }),
      ClosedSection: () => $.evolve({ expanded: Option.none(), editor: Option.none() }),
      OpenedEditor: ({ editor }) =>
        $.evolve({
          editor: Option.some(editor),
          expanded:
            BoardEditor.is('Checklist')(editor) && Option.isNone(editor.checklist)
              ? Option.some(BoardSection.Reminders({ checklistId: null }))
              : $.model.expanded,
        }),
      ClosedEditor: () => $.evolve({ editor: Option.none() }),
      PickedColor: ({ preset }) => {
        if (!Predicate.isTagged($.queries.bootstrap, 'Success')) {
          return $.model
        }
        return $.evolve({ colorFailed: false }).run(
          UpdateHubSettingsCommand.make({ ...$.queries.bootstrap.value.settings, themePreset: preset }).pipe(
            Command.match({
              onSuccess: () => BoardPageMessage.SavedColor(),
              onFailure: () => BoardPageMessage.FailedColor(),
            }),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      SavedColor: () =>
        Option.exists($.model.expanded, BoardSection.is('Colors')) ? $.evolve({ expanded: Option.none() }) : $.model,
      FailedColor: () => $.evolve({ colorFailed: true }),
    }),
  head: () => [Head.title('Wall Board')],
  view: (h, model) => {
    const { todayIso, timezone, offsetMinutes, nowMs, effectiveTheme } = h.props
    const bootstrap = Predicate.isTagged(h.queries.bootstrap, 'Success') ? h.queries.bootstrap.value : undefined
    const settings = bootstrap?.settings ?? defaultHubSettings
    const highContrast = model.defaultEink === settings.defaultEink ? model.highContrast : settings.defaultEink
    const members = bootstrap?.members ?? []
    const sources = Predicate.isTagged(h.queries.sources, 'Success') ? h.queries.sources.value : []
    const events = Predicate.isTagged(h.queries.events, 'Success') ? h.queries.events.value : []
    const checklists = Predicate.isTagged(h.queries.checklists, 'Success')
      ? Arr.filter(h.queries.checklists.value, (checklist) => checklist.pinnedToBoard)
      : []
    const { clockFormat } = settings
    const time = { timezone, offsetMinutes, clockFormat }
    const eventsOn = (dateIso: string) => eventsForDate({ events, dateIso, ...time })
    const clockAt = (epochMs: number) =>
      formatClock({
        epochMs,
        clockFormat,
        offsetMinutes: offsetMinutesForTimezone({ timezone, epochMs, fallbackOffsetMinutes: offsetMinutes }),
      })
    const todayEvents = eventsOn(todayIso)
    const today = previewItems(todayEvents, 3)
    const upcomingDates = upcomingDatesFor(todayIso)
    const dayNotes = Predicate.isTagged(h.queries.dayNotes, 'Success') ? h.queries.dayNotes.value : []
    const notesByDate = HashMap.fromIterable(Arr.map(dayNotes, (note) => [note.dateIso, note] as const))
    const reminders = previewItems(checklists, 3)
    const open = (section: typeof BoardSection.Type) => BoardPageMessage.OpenedSection({ section })
    // The card is the button; the count pill is part of the same touch target.
    const morePill = (count: number) =>
      count > 0 &&
      h.span
        .class('w-fit rounded-full border border-rule-strong bg-paper px-2 py-0.5 text-xs font-semibold text-ink')
        .children(`+${String(count)} more`)

    const openEvent = (dateIso: string, event: Option.Option<CalendarEvent>) =>
      BoardPageMessage.OpenedEditor({ editor: BoardEditor.Event({ dateIso, event }) })
    const openChecklist = (checklist: Option.Option<Checklist>) =>
      BoardPageMessage.OpenedEditor({ editor: BoardEditor.Checklist({ checklist }) })

    const eventDetails = (event: CalendarEvent, dateIso?: string) => {
      const cardClass = 'eink-card flex min-w-0 flex-col gap-0.5 rounded-lg border border-rule bg-canvas px-3 py-2'
      const border = {
        borderLeftWidth: '5px',
        borderLeftColor: highContrast ? '#000000' : accentForSource({ sourceId: event.sourceId, sources }).dot,
      }
      const details = [
        h.span
          .class(
            dateIso === undefined ? 'truncate text-base font-semibold lg:text-lg' : 'break-words text-lg font-semibold'
          )
          .children(event.title),
        h.span
          .class('flex items-center gap-2')
          .children(
            h.span
              .class('shrink-0 font-mono-tabular text-sm text-secondary')
              .children(formatTimeRange({ event, ...time })),
            h.span
              .class(dateIso === undefined ? 'min-w-0 overflow-hidden max-h-5' : 'min-w-0')
              .children(renderMemberAvatars({ h, event, members, highContrast }))
          ),
        Str.isNonEmpty(event.location) &&
          h.span
            .class(dateIso === undefined ? 'truncate text-sm text-secondary' : 'break-words text-sm text-secondary')
            .children(event.location),
        dateIso !== undefined &&
          Str.isNonEmpty(event.description) &&
          h.span.class('whitespace-pre-wrap break-words text-sm text-secondary').children(event.description),
      ]
      return dateIso === undefined
        ? h.span.key(event.id).class(cardClass).style(border).children(details)
        : h.button
            .key(event.id)
            .class(cardClass, 'touch-target', triggerClass)
            .style(border)
            .attr('type', 'button')
            .attr('aria-haspopup', 'dialog')
            .attr('aria-label', `Edit ${event.title}`)
            .on('click', openEvent(dateIso, Option.some(event)))
            .children(details)
    }

    const renderUpcomingDay = (dateIso: string) => {
      const parts = formatDayShort(dateIso)
      const weekday = weekdayIndexIso(dateIso)
      const weekend = weekday === 0 || weekday === 6
      const day = previewItems(eventsOn(dateIso), 2)
      const note = Option.getOrUndefined(HashMap.get(notesByDate, dateIso))
      const drawing =
        note !== undefined && Arr.length(note.strokes) > 0
          ? h.span.class('block w-full overflow-hidden rounded border border-rule bg-ink-paper').children(
              renderInkNoteCanvas({
                h,
                note,
                highContrast,
                effectiveTheme,
                size: 'day',
              })
            )
          : undefined
      return h.button
        .key(dateIso)
        .attr('type', 'button')
        .attr('aria-haspopup', 'dialog')
        .attr(
          'aria-label',
          `Expand ${formatDayLong(dateIso)}${day.hiddenCount > 0 ? `, +${String(day.hiddenCount)} more` : ''}`
        )
        .attr('title', weekend ? 'Weekend' : undefined)
        .class(
          'eink-card flex min-w-0 flex-col gap-1 overflow-hidden rounded-xl border border-rule p-2',
          triggerClass,
          weekend ? 'border-rule-strong bg-weekend' : 'bg-canvas'
        )
        .on('click', open(BoardSection.Upcoming({ dateIso })))
        .children(
          h.span
            .class('w-full truncate border-b border-rule pb-1 text-sm font-bold')
            .children(`${parts.weekday}, ${parts.month} ${parts.day}`),
          drawing,
          day.items.length === 0
            ? h.span.class('text-xs text-muted').children('Open')
            : Arr.map(day.items, (event) =>
                h.span
                  .key(event.id)
                  .class('flex w-full min-w-0 items-center gap-1 text-xs lg:text-sm')
                  .children(
                    h.span.class('size-2 shrink-0 rounded-full').style({
                      backgroundColor: highContrast
                        ? '#000000'
                        : accentForSource({ sourceId: event.sourceId, sources }).dot,
                    }),
                    h.span.class('min-w-0 grow truncate font-medium').children(event.title),
                    h.span
                      .class('shrink-0 font-mono-tabular text-xs text-secondary')
                      .children(event.allDay ? 'All day' : clockAt(event.startAtMs))
                  )
              ),
          morePill(day.hiddenCount)
        )
    }

    const inkProps = { highContrast, effectiveTheme }
    const scratchpad = (dateIso: string) =>
      InkScratchpad(h, {
        key: dateIso,
        props: { ...inkProps, dateIso, heading: 'Day Ink Scratchpad', compact: true },
      })
    const expandedAgenda = (dateIso: string) => {
      const agenda = eventsOn(dateIso)
      const note = Option.getOrUndefined(HashMap.get(notesByDate, dateIso))
      const previewProps = { ...inkProps, dateIso, compact: false }
      return {
        title: dateIso === todayIso ? 'Today' : formatDayLong(dateIso),
        actions: [
          h.button
            .attr('type', 'button')
            .class(primaryButton)
            .on('click', openEvent(dateIso, Option.none()))
            .children('+ Add Event'),
          h.button
            .attr('type', 'button')
            .class(secondaryButton)
            .on('click', open(BoardSection.Drawing({ dateIso })))
            .children('✎ Draw / Note'),
        ],
        content: [
          ...(agenda.length > 0
            ? Arr.map(agenda, (event) => eventDetails(event, dateIso))
            : [h.p.children('No scheduled events.')]),
          dateIso !== todayIso &&
            (note === undefined
              ? InkPreview(h, { key: `upcoming-${dateIso}`, props: previewProps })
              : InkPreview(h, { key: `upcoming-${dateIso}`, props: { ...previewProps, note } })),
        ],
      }
    }
    const overlay = Option.map(model.expanded, (section) =>
      BoardSection.match(section, {
        Today: () => expandedAgenda(todayIso),
        Upcoming: ({ dateIso }) => expandedAgenda(dateIso),
        Drawing: ({ dateIso }) => ({
          title: `Draw / Note: ${formatDayLong(dateIso)}`,
          actions: h.button
            .attr('type', 'button')
            .class(secondaryButton)
            .on('click', open(dateIso === todayIso ? BoardSection.Today() : BoardSection.Upcoming({ dateIso })))
            .children('Back'),
          content: scratchpad(dateIso),
        }),
        Note: () => (settings.showPinnedNote ? { title: 'Pinned Note', content: scratchpad(todayIso) } : undefined),
        Reminders: ({ checklistId }) => {
          if (!settings.showRemindersOnBoard) {
            return undefined
          }
          const selected = checklistId === null ? checklists : Arr.filter(checklists, ({ id }) => id === checklistId)
          return {
            title: 'Daily Reminders',
            actions: h.button
              .attr('type', 'button')
              .class(primaryButton)
              .on('click', openChecklist(Option.none()))
              .children('+ New Checklist'),
            content: Match.valueTags(h.queries.checklists, {
              Initial: () => h.p.attr('role', 'status').children('Loading reminders…'),
              Failure: () => h.p.attr('role', 'status').children('Could not load reminders.'),
              Success: () =>
                selected.length === 0
                  ? h.p.children('No pinned reminders.')
                  : Arr.map(selected, (checklist) =>
                      ChecklistCard(h, {
                        key: checklist.id,
                        props: {
                          checklist,
                          todayIso,
                          weekStartIso: mondayOfWeek(todayIso),
                          editable: true,
                          compact: false,
                          highContrast,
                        },
                        onEmit: () => openChecklist(Option.some(checklist)),
                      })
                    ),
            }),
          }
        },
        Colors: () => ({
          title: 'Board Colors',
          content: [
            highContrast && h.p.class('text-sm').children('Turn off E-Ink Mode to see the new board color.'),
            Match.valueTags(h.queries.bootstrap, {
              Initial: () => h.p.attr('role', 'status').children('Loading colors…'),
              Failure: () => h.p.attr('role', 'status').children('Could not load colors.'),
              Success: () =>
                h.div.class('grid grid-cols-2 gap-2 sm:grid-cols-4').children(
                  Arr.map(boardColorSwatches, ({ preset, color }) => {
                    const selected = settings.themePreset === preset
                    return h.button
                      .key(preset)
                      .attr('type', 'button')
                      .attr('aria-pressed', selected ? 'true' : 'false')
                      .class(
                        'touch-target flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm font-semibold disabled:opacity-60',
                        selected
                          ? 'border-ink bg-action text-on-action hover:bg-action-hover'
                          : 'border-rule-strong hover:bg-surface'
                      )
                      .disabled(h.isRunning(UpdateHubSettingsCommand))
                      .on('click', BoardPageMessage.PickedColor({ preset }))
                      .children(
                        !highContrast &&
                          h.span
                            .class('size-6 shrink-0 rounded-full border border-rule-strong')
                            .style({ background: color }),
                        preset === 'pink' ? 'Blush Pink' : paletteLabels[preset]
                      )
                  })
                ),
            }),
            model.colorFailed && h.p.attr('role', 'alert').children('Could not change the board color. Try again.'),
          ],
        }),
      })
    ).pipe(Option.getOrUndefined)
    const editor = Option.map(model.editor, (editor) =>
      BoardEditor.match(editor, {
        Event: ({ dateIso, event }) =>
          EventModal(h, {
            key: Option.isSome(event) ? `edit-${event.value.id}` : `create-${dateIso}`,
            props: { event, defaultDateIso: dateIso, offsetMinutes, timezone, members, native: true, highContrast },
            onEmit: () => BoardPageMessage.ClosedEditor(),
          }),
        Checklist: ({ checklist }) =>
          ChecklistEditor(h, {
            props: { checklist, pinNewToBoard: true },
            onEmit: () => BoardPageMessage.ClosedEditor(),
          }),
      })
    ).pipe(Option.getOrUndefined)

    return h.div
      .attr('data-eink', highContrast ? 'true' : 'false')
      .class(
        'flex min-h-screen w-full flex-col gap-3 bg-canvas p-4 text-ink lg:h-dvh lg:min-h-0 lg:overflow-hidden lg:p-5'
      )
      .children(
        h.header
          .class(
            'flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-rule pb-3 lg:flex-nowrap',
            highContrast && 'border-b-2'
          )
          .children(
            h.div
              .class('min-w-0')
              .children(
                h.p.class('truncate text-sm text-secondary').children(`${settings.hubTitle} · Wall Board`),
                h.h1.class('truncate text-2xl font-bold tracking-tight lg:text-3xl').children(formatDayLong(todayIso))
              ),
            h.div.class('flex shrink-0 items-center gap-3').children(
              h.div
                .class('font-mono-tabular text-2xl font-bold tracking-tight lg:text-4xl')
                .attr('aria-label', 'Current time')
                .children(clockAt(nowMs)),
              h.button
                .attr('type', 'button')
                .attr('aria-pressed', highContrast ? 'true' : 'false')
                .class(
                  'touch-target rounded-xl border border-rule px-3 py-1.5 text-sm font-semibold',
                  highContrast ? 'border-2 bg-action text-on-action' : 'bg-paper text-ink hover:bg-surface'
                )
                .on('click', BoardPageMessage.ToggledHighContrast())
                .children(highContrast ? 'E-Ink: On' : 'E-Ink Mode'),
              h.button
                .attr('type', 'button')
                .attr('aria-haspopup', 'dialog')
                .class(secondaryButton)
                .on('click', open(BoardSection.Colors()))
                .children('Colors')
            )
          ),
        h.main.class('grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12 lg:grid-rows-1').children(
          h.div.class('flex min-h-0 min-w-0 flex-col gap-3 lg:col-span-4').children(
            h.section
              .class('relative paper-card eink-card flex shrink-0 flex-col gap-2 overflow-hidden p-3')
              .attr('aria-label', 'Today agenda')
              .children(
                h.h2.class('text-xl font-bold').children('Today'),
                today.items.length === 0
                  ? h.p.class('text-muted').children('No scheduled events today.')
                  : Arr.map(today.items, (event) => eventDetails(event)),
                h.button
                  .attr('type', 'button')
                  .attr('aria-haspopup', 'dialog')
                  .attr(
                    'aria-label',
                    `Expand Today${today.hiddenCount > 0 ? `, +${String(today.hiddenCount)} more` : ''}`
                  )
                  .class(
                    'w-fit text-left after:absolute after:inset-0 after:cursor-pointer focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus'
                  )
                  .on('click', open(BoardSection.Today()))
                  .children(
                    today.hiddenCount > 0
                      ? morePill(today.hiddenCount)
                      : h.span.class('text-xs font-semibold text-secondary').children('View agenda')
                  )
              ),
            settings.showPinnedNote &&
              h.section
                .class('relative paper-card eink-card flex flex-1 min-h-0 flex-col gap-2 overflow-hidden p-3')
                .attr('aria-label', 'Pinned ink note')
                .children(
                  h.h2.class('shrink-0 text-xl font-bold').children('Pinned Note'),
                  h.div.class('flex min-h-0 flex-1 flex-col overflow-hidden').children(
                    InkPreview(h, {
                      key: `board-${todayIso}`,
                      props: { ...inkProps, dateIso: todayIso, compact: true },
                    })
                  ),
                  h.button
                    .attr('type', 'button')
                    .attr('aria-haspopup', 'dialog')
                    .attr('aria-label', 'Expand Pinned Note')
                    .class(
                      'w-fit shrink-0 text-xs font-semibold text-secondary after:absolute after:inset-0 after:cursor-pointer focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus'
                    )
                    .on('click', open(BoardSection.Note()))
                    .children('View note')
                )
          ),
          h.div.class('flex min-h-0 min-w-0 flex-col gap-3 lg:col-span-8').children(
            h.section
              .class('paper-card eink-card flex shrink-0 flex-col gap-2 overflow-hidden p-3')
              .attr('aria-label', 'Next 7 days')
              .children(
                h.h2.class('text-xl font-bold').children('Next 7 Days'),
                h.div
                  .class('grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4')
                  .children(Arr.map(upcomingDates, renderUpcomingDay))
              ),
            settings.showRemindersOnBoard &&
              h.section
                .class('paper-card eink-card flex min-h-0 flex-col gap-2 overflow-hidden p-3')
                .attr('aria-label', 'Daily reminders')
                .children(
                  h.h2.class('text-xl font-bold').children(
                    h.button
                      .attr('type', 'button')
                      .attr('aria-haspopup', 'dialog')
                      .class('touch-target rounded-lg text-left hover:underline')
                      .on('click', open(BoardSection.Reminders({ checklistId: null })))
                      .children('Daily Reminders')
                  ),
                  Match.valueTags(h.queries.checklists, {
                    Initial: () => h.p.attr('role', 'status').children('Loading reminders…'),
                    Failure: () => h.p.attr('role', 'status').children('Could not load reminders.'),
                    Success: () =>
                      reminders.items.length === 0
                        ? h.p.class('text-muted').children('No pinned reminders.')
                        : h.div.class('grid grid-cols-1 gap-2 sm:grid-cols-3').children(
                            Arr.map(reminders.items, (checklist) => {
                              const preview = previewItems(checklist.items, 2)
                              return h.button
                                .key(checklist.id)
                                .attr('type', 'button')
                                .attr('aria-haspopup', 'dialog')
                                .attr('aria-label', `Expand ${checklist.title}`)
                                .class('eink-card min-w-0 rounded-xl border border-rule bg-canvas p-2', triggerClass)
                                .on('click', open(BoardSection.Reminders({ checklistId: checklist.id })))
                                .children(
                                  h.span.class('block truncate font-semibold').children(checklist.title),
                                  Arr.map(preview.items, (item) =>
                                    h.span
                                      .key(item.id)
                                      .class('block truncate text-sm text-secondary')
                                      .children(item.label)
                                  ),
                                  morePill(preview.hiddenCount)
                                )
                            })
                          ),
                  }),
                  reminders.hiddenCount > 0 &&
                    h.button
                      .attr('type', 'button')
                      .attr('aria-haspopup', 'dialog')
                      .class('touch-target w-fit cursor-pointer')
                      .on('click', open(BoardSection.Reminders({ checklistId: null })))
                      .children(morePill(reminders.hiddenCount))
                )
          )
        ),
        overlay !== undefined &&
          h.dialog
            .modal(true)
            .attr('aria-labelledby', 'board-overlay-title')
            .class(
              'paper-card eink-card m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl overflow-hidden p-0 backdrop:bg-scrim/50'
            )
            .on('cancel', BoardPageMessage.ClosedSection())
            .children(
              h.div
                .class('flex max-h-[calc(100dvh-2rem)] flex-col')
                .children(
                  h.header
                    .class('flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3')
                    .children(
                      h.h2.id('board-overlay-title').class('text-xl font-bold').children(overlay.title),
                      h.div
                        .class('flex flex-wrap gap-2')
                        .children(
                          'actions' in overlay && overlay.actions,
                          h.button
                            .attr('type', 'button')
                            .attr('autofocus', '')
                            .class(secondaryButton)
                            .on('click', BoardPageMessage.ClosedSection())
                            .children('Close')
                        )
                    ),
                  h.div.class('flex min-h-0 flex-col gap-3 overflow-y-auto p-4').children(overlay.content)
                )
            ),
        editor
      )
  },
})
