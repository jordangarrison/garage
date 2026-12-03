import { Head, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Duration from 'effect/Duration'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import { GetBootstrap, ListEvents } from '../api.js'
import {
  MILLIS_PER_DAY,
  addDaysIso,
  dateIsoFromEpochMs,
  eventsForDate,
  formatClock,
  formatDayLong,
  formatDayShort,
  formatTimeRange,
  groupUpcomingBoardDays,
  nextDaysIso,
  utcMidnightMs,
} from '../calendar-math.js'
import { InkPreview } from '../components/InkPreview.js'
import { PinnedChecklists } from '../components/PinnedChecklists.js'
import { defaultHubSettings } from '../rpc.js'
import { EffectiveTheme } from '../theme.js'
import { primaryAccentForEvent, resolveEventMembers } from '../view-helpers.js'

export const BoardPageMessage = UiSchema.TaggedEnum({
  ClockTicked: { nowMs: Schema.Finite },
  ToggledHighContrast: {},
  LoadedEinkDefault: { enabled: Schema.Boolean },
  AwaitingSettings: {},
})

const boardRange = (todayIso: string) => {
  const startAtMs = Option.getOrElse(utcMidnightMs(addDaysIso({ dateIso: todayIso, deltaDays: -1 })), () => 0)
  return { startAtMs, endAtMs: startAtMs + 10 * MILLIS_PER_DAY }
}

const upcomingGridClass = (columns: number): string => {
  const shrink = 'grid min-w-0 gap-1.5 *:min-w-0'
  if (columns === 3) {
    return `${shrink} grid-cols-1 sm:grid-cols-3`
  }
  if (columns === 2) {
    return `${shrink} grid-cols-1 sm:grid-cols-2`
  }
  return `${shrink} grid-cols-1`
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const BoardPage = Html.component({
  name: 'BoardPage',
  props: Schema.Struct({
    initialNowMs: Schema.Finite,
    offsetMinutes: Schema.Finite,
    effectiveTheme: EffectiveTheme,
  }),
  model: Schema.Struct({
    nowMs: Schema.Finite,
    highContrast: Schema.Boolean,
    defaultEink: Schema.Boolean,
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
    events: {
      query: ListEvents,
      args: ({ model, props }) =>
        boardRange(dateIsoFromEpochMs({ epochMs: model.nowMs, offsetMinutes: props.offsetMinutes })),
    },
  },
}).make({
  init: ($) => ({
    nowMs: $.props.initialNowMs,
    highContrast: defaultHubSettings.defaultEink,
    defaultEink: defaultHubSettings.defaultEink,
  }),
  update: ($, message) =>
    BoardPageMessage.match(message, {
      ClockTicked: ({ nowMs }) => $.evolve({ nowMs }),
      ToggledHighContrast: () => $.evolve({ highContrast: !$.model.highContrast }),
      LoadedEinkDefault: ({ enabled }) =>
        enabled === $.model.defaultEink ? $.model : $.evolve({ defaultEink: enabled, highContrast: enabled }),
      AwaitingSettings: () => $.model,
    }),
  subscriptions: () => [
    Subscription.make(
      'board-clock',
      Stream.tick(Duration.seconds(15)).pipe(
        Stream.mapEffect(() => Clock.currentTimeMillis),
        Stream.map((nowMs) => BoardPageMessage.ClockTicked({ nowMs }))
      )
    ),
  ],
  head: () => [Head.title('Wall Board')],
  view: (h, model) => {
    const offsetMinutes = h.props.offsetMinutes
    const todayIso = dateIsoFromEpochMs({ epochMs: model.nowMs, offsetMinutes })
    const bootstrap = Predicate.isTagged(h.queries.bootstrap, 'Success') ? h.queries.bootstrap.value : undefined
    const settings = bootstrap?.settings ?? defaultHubSettings
    const highContrast =
      bootstrap === undefined || model.defaultEink === settings.defaultEink ? model.highContrast : settings.defaultEink
    const members = bootstrap?.members ?? []
    const { clockFormat } = settings

    const events = Match.valueTags(h.queries.events, {
      Initial: () => [],
      Failure: () => [],
      Success: ({ value }) => value,
    })

    const todayEvents = eventsForDate({ events, dateIso: todayIso, offsetMinutes })
    const upcomingDates = nextDaysIso({ startDateIso: addDaysIso({ dateIso: todayIso, deltaDays: 1 }), count: 7 })
    const upcomingSegments = groupUpcomingBoardDays(upcomingDates)

    const renderUpcomingDay = (dateIso: string, onWeekend: boolean) => {
      const parts = formatDayShort(dateIso)
      const dayEvents = eventsForDate({ events, dateIso, offsetMinutes })
      return h.div
        .key(dateIso)
        .class(
          'eink-card flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-xl border border-rule p-2.5',
          onWeekend ? 'bg-paper' : 'bg-canvas'
        )
        .children(
          h.div
            .class('flex items-baseline justify-between gap-2 border-b border-rule pb-1')
            .children(
              h.span
                .class('min-w-0 break-words text-sm font-bold lg:text-base')
                .children(`${parts.weekday}, ${parts.month} ${parts.day}`),
              h.span.class('shrink-0 font-mono-tabular text-xs text-muted').children(`${String(Arr.length(dayEvents))}`)
            ),
          Arr.length(dayEvents) === 0
            ? h.span.class('text-xs text-muted lg:text-sm').children('Open')
            : h.ul.class('flex min-w-0 flex-col gap-1').children(
                Arr.map(Arr.take(dayEvents, 4), (event) => {
                  const accent = primaryAccentForEvent({ event, members })
                  return h.li
                    .key(event.id)
                    .class('flex min-w-0 flex-col gap-0.5 overflow-hidden')
                    .children(
                      h.span
                        .class(
                          'flex min-w-0 items-start gap-1.5 break-words text-xs font-medium leading-snug lg:text-sm'
                        )
                        .children(
                          h.span
                            .class('mt-1 h-2 w-2 shrink-0 rounded-full')
                            .style({ backgroundColor: highContrast ? 'var(--hub-ink)' : accent.dot }),
                          h.span.class('min-w-0 break-words').children(event.title)
                        ),
                      h.span
                        .class('min-w-0 break-words pl-3.5 font-mono-tabular text-xs text-secondary lg:text-sm')
                        .children(formatTimeRange({ event, offsetMinutes, clockFormat }))
                    )
                })
              )
        )
    }

    return h.div
      .attr('data-eink', highContrast ? 'true' : 'false')
      .class(
        'flex min-h-screen w-full flex-col gap-3 bg-canvas p-4 text-ink lg:h-dvh lg:min-h-0 lg:gap-4 lg:overflow-hidden lg:p-5'
      )
      .children(
        h.header
          .class(
            'flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3 lg:flex-nowrap',
            highContrast && 'border-b-2'
          )
          .children(
            h.div
              .class('flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1')
              .children(
                h.span
                  .class('min-w-0 break-words font-mono-tabular text-xs font-semibold tracking-widest text-muted')
                  .children(`${settings.hubTitle} · Wall Board`),
                h.h1.class('min-w-0 text-2xl font-bold tracking-tight lg:text-3xl').children(formatDayLong(todayIso))
              ),
            h.div.class('flex shrink-0 items-center gap-3').children(
              h.div
                .class('font-mono-tabular text-2xl font-bold tracking-tight lg:text-4xl')
                .attr('aria-label', 'Current time')
                .children(formatClock({ epochMs: model.nowMs, offsetMinutes, clockFormat })),
              h.button
                .attr('type', 'button')
                .attr('aria-pressed', highContrast ? 'true' : 'false')
                .class(
                  'touch-target inline-flex items-center justify-center rounded-xl border border-rule px-3 py-1.5 text-sm font-semibold',
                  highContrast ? 'border-2 bg-action text-on-action' : 'bg-paper text-ink hover:bg-surface'
                )
                .on('click', BoardPageMessage.ToggledHighContrast())
                .children(highContrast ? 'E-Ink: On' : 'E-Ink Mode')
            )
          ),
        h.main.class('grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12').children(
          h.div.class('flex min-h-0 flex-col gap-3 lg:col-span-4').children(
            h.section
              .class('paper-card eink-card flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4')
              .attr('aria-label', 'Today agenda')
              .children(
                h.div
                  .class('flex items-center justify-between gap-2')
                  .children(
                    h.h2.class('text-lg font-bold tracking-tight lg:text-xl').children('Today'),
                    h.span
                      .class('font-mono-tabular text-lg font-medium text-secondary')
                      .children(String(Arr.length(todayEvents)))
                  ),
                Arr.length(todayEvents) === 0
                  ? h.p.class('py-6 text-xl text-muted').children('No scheduled events today.')
                  : h.ul.class('flex flex-col gap-3').children(
                      Arr.map(todayEvents, (event) => {
                        const accent = primaryAccentForEvent({ event, members })
                        const eventMembers = resolveEventMembers({ event, members })
                        return h.li
                          .key(event.id)
                          .class(
                            'eink-card flex min-w-0 flex-col gap-1 overflow-hidden rounded-xl border border-rule bg-canvas p-4'
                          )
                          .style({
                            borderLeftWidth: '6px',
                            borderLeftColor: highContrast ? 'var(--hub-ink)' : accent.dot,
                          })
                          .children(
                            h.div
                              .class('flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1')
                              .children(
                                h.span
                                  .class('min-w-0 break-words text-xl font-semibold leading-snug lg:text-2xl')
                                  .children(event.title),
                                h.span
                                  .class('shrink-0 font-mono-tabular text-base font-medium text-secondary lg:text-lg')
                                  .children(formatTimeRange({ event, offsetMinutes, clockFormat }))
                              ),
                            Str.isNonEmpty(event.location) &&
                              h.span.class('text-base text-muted').children(event.location),
                            Arr.length(eventMembers) > 0 &&
                              h.div
                                .class('mt-1 flex flex-wrap gap-2')
                                .children(
                                  Arr.map(eventMembers, (member) =>
                                    h.span
                                      .key(member.id)
                                      .class(
                                        'rounded-full border border-rule bg-paper px-3 py-0.5 text-sm font-semibold text-ink'
                                      )
                                      .children(member.displayName)
                                  )
                                )
                          )
                      })
                    )
              ),
            settings.showPinnedNote &&
              h.section
                .class('paper-card eink-card flex shrink-0 flex-col gap-2 p-4')
                .attr('aria-label', 'Pinned ink note')
                .children(
                  h.h2.class('text-lg font-bold tracking-tight lg:text-xl').children('Pinned Note'),
                  InkPreview(h, {
                    key: `board-ink-${todayIso}`,
                    props: {
                      dateIso: todayIso,
                      highContrast,
                      effectiveTheme: h.props.effectiveTheme,
                    },
                  })
                )
          ),
          h.div.class('flex min-h-0 min-w-0 flex-col gap-3 lg:col-span-8').children(
            h.section
              .class('paper-card eink-card flex min-h-0 shrink flex-col gap-2 overflow-y-auto p-4')
              .attr('aria-label', 'Next 7 days')
              .children(
                h.h2.class('shrink-0 text-lg font-bold tracking-tight lg:text-xl').children('Next 7 Days'),
                h.div.class('flex min-w-0 flex-col gap-2').children(
                  Arr.map(upcomingSegments, (segment) => {
                    const anchor = Option.getOrElse(Arr.head(segment.dates), () => segment.kind)
                    const onWeekend = segment.kind === 'weekend'
                    const grid = h.div
                      .class(upcomingGridClass(segment.columns))
                      .children(Arr.map(segment.dates, (dateIso) => renderUpcomingDay(dateIso, onWeekend)))
                    if (!onWeekend) {
                      return h.div.key(`weekday-${anchor}`).children(grid)
                    }
                    return h.div
                      .key(`weekend-${anchor}`)
                      .attr('aria-label', 'Weekend')
                      .class(
                        'eink-card flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-xl border border-rule-strong bg-weekend p-2'
                      )
                      .children(
                        h.h3.class('text-sm font-bold uppercase tracking-widest text-ink').children('Weekend'),
                        grid
                      )
                  })
                )
              ),
            settings.showRemindersOnBoard &&
              h.div.class('min-h-0 flex-1 overflow-y-auto').children(
                PinnedChecklists(h, {
                  props: { todayIso, highContrast, showManageLink: false, compact: true },
                })
              )
          )
        )
      )
  },
})
