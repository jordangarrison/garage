import { Head, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarEvent } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetBootstrap, ListEvents } from '../api.js'
import {
  MILLIS_PER_DAY,
  addDaysIso,
  eventsForDate,
  formatDayLong,
  formatDayShort,
  formatTimeRange,
  nextDaysIso,
  utcMidnightMs,
} from '../calendar-math.js'
import { renderAppShell } from '../components/AppShell.js'
import { EventModal, EventModalEvents } from '../components/EventModal.js'
import { InkScratchpad } from '../components/InkScratchpad.js'
import { PinnedChecklists } from '../components/PinnedChecklists.js'
import { AppRoute } from '../routes.js'
import { memberAccentForToken, primaryAccentForEvent, resolveEventMembers } from '../view-helpers.js'

export const HomePageMessage = UiSchema.TaggedEnum({
  OpenedNewEvent: { dateIso: Schema.String },
  OpenedEditEvent: { event: CalendarEvent },
  ClosedModal: {},
})

const Closed = Schema.TaggedStruct('Closed', {})
const Creating = Schema.TaggedStruct('Creating', { dateIso: Schema.String })
const Editing = Schema.TaggedStruct('Editing', { event: CalendarEvent })
const ModalState = Schema.Union([Closed, Creating, Editing])

const homeRange = (todayIso: string) => {
  const startAtMs = Option.getOrElse(utcMidnightMs(addDaysIso({ dateIso: todayIso, deltaDays: -1 })), () => 0)
  return { startAtMs, endAtMs: startAtMs + 10 * MILLIS_PER_DAY }
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const HomePage = Html.component({
  name: 'HomePage',
  props: Schema.Struct({
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
  }),
  model: Schema.Struct({
    modal: ModalState,
  }),
  message: HomePageMessage,
  queries: {
    bootstrap: {
      query: GetBootstrap,
      args: () => ({}),
    },
    events: {
      query: ListEvents,
      args: ({ props }) => homeRange(props.todayIso),
    },
  },
}).make({
  init: () => ({
    modal: Closed.make({}),
  }),
  update: ($, message) =>
    HomePageMessage.match(message, {
      OpenedNewEvent: ({ dateIso }) => $.evolve({ modal: Creating.make({ dateIso }) }),
      OpenedEditEvent: ({ event }) => $.evolve({ modal: Editing.make({ event }) }),
      ClosedModal: () => $.evolve({ modal: Closed.make({}) }),
    }),
  head: () => [Head.title('Home')],
  view: (h, model) => {
    const todayIso = h.props.todayIso
    const offsetMinutes = h.props.offsetMinutes
    const bootstrap = Predicate.isTagged(h.queries.bootstrap, 'Success') ? h.queries.bootstrap.value : undefined
    const members = bootstrap?.members ?? []
    const events = Match.valueTags(h.queries.events, {
      Initial: () => [],
      Failure: () => [],
      Success: ({ value }) => value,
    })
    const eventsError = Match.valueTags(h.queries.events, {
      Initial: () => Option.none(),
      Success: () => Option.none(),
      Failure: () => Option.some('Unable to reach the calendar server right now.'),
    })

    const todayEvents = eventsForDate({ events, dateIso: todayIso, offsetMinutes })
    const upcomingDates = nextDaysIso({ startDateIso: addDaysIso({ dateIso: todayIso, deltaDays: 1 }), count: 7 })
    const upcomingCount = Arr.reduce(
      upcomingDates,
      0,
      (acc, dateIso) => acc + Arr.length(eventsForDate({ events, dateIso, offsetMinutes }))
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
              Closed: () => HomePageMessage.ClosedModal(),
              Saved: () => HomePageMessage.ClosedModal(),
              Deleted: () => HomePageMessage.ClosedModal(),
            }),
        }),
      Editing: ({ event: existing }) =>
        EventModal(h, {
          key: `edit-${existing.id}`,
          props: {
            event: Option.some(existing),
            defaultDateIso: todayIso,
            offsetMinutes,
            members,
          },
          onEmit: (event) =>
            EventModalEvents.match(event, {
              Closed: () => HomePageMessage.ClosedModal(),
              Saved: () => HomePageMessage.ClosedModal(),
              Deleted: () => HomePageMessage.ClosedModal(),
            }),
        }),
    })

    const content = h.div.class('flex flex-col gap-6').children(
      h.section
        .class('paper-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6')
        .children(
          h.div
            .class('flex flex-col gap-1')
            .children(
              h.span
                .class('font-mono-tabular text-xs font-medium uppercase tracking-widest text-[#71717A]')
                .children('Today'),
              h.h1
                .class('text-2xl font-semibold tracking-tight text-[#18181B] sm:text-3xl')
                .children(formatDayLong(todayIso)),
              h.div
                .class('mt-1 flex flex-wrap items-center gap-3 text-sm text-[#52525B]')
                .children(
                  h.span
                    .class('font-mono-tabular rounded-full border border-[#E7E2D8] bg-[#FAF8F5] px-3 py-1 text-xs')
                    .children(
                      `${String(Arr.length(todayEvents))} ${Arr.length(todayEvents) === 1 ? 'event' : 'events'} today`
                    ),
                  h.span
                    .class('font-mono-tabular rounded-full border border-[#E7E2D8] bg-[#FAF8F5] px-3 py-1 text-xs')
                    .children(`${String(upcomingCount)} in next 7 days`)
                )
            ),
          h.div.class('flex flex-wrap items-center gap-2.5').children(
            h.button
              .attr('type', 'button')
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl bg-[#18181B] px-5 py-2.5 text-sm font-medium text-[#FAF8F5] hover:bg-[#27272A]'
              )
              .on('click', HomePageMessage.OpenedNewEvent({ dateIso: todayIso }))
              .children('+ Add Event'),
            h.a
              .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'week', date: todayIso } })))
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl border border-[#E7E2D8] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#18181B] hover:bg-[#F3EFE8]'
              )
              .children('Open Calendar')
          )
        ),
      Option.match(eventsError, {
        onNone: () => false,
        onSome: (err) =>
          h.div
            .attr('role', 'status')
            .class('rounded-xl border border-[#E9C5B7] bg-[#FDF0EB] px-4 py-3 text-sm text-[#8C3B22]')
            .children(err),
      }),
      h.div.class('grid grid-cols-1 gap-6 lg:grid-cols-12').children(
        h.div.class('flex flex-col gap-6 lg:col-span-7').children(
          h.section
            .class('paper-card flex flex-col gap-4 p-5')
            .attr('aria-label', "Today's schedule")
            .children(
              h.div.class('flex items-center justify-between gap-3').children(
                h.h2.class('text-base font-semibold tracking-tight text-[#18181B]').children("Today's Schedule"),
                h.a
                  .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'day', date: todayIso } })))
                  .class(
                    'touch-target inline-flex items-center rounded-lg px-3 py-2 text-xs font-medium text-[#52525B] hover:bg-[#F3EFE8] hover:text-[#18181B]'
                  )
                  .children('Day view')
              ),
              Arr.length(todayEvents) === 0
                ? h.div
                    .class(
                      'paper-inset flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center'
                    )
                    .children(
                      h.p.class('text-sm text-[#52525B]').children('Your schedule is clear for the rest of today.'),
                      h.button
                        .attr('type', 'button')
                        .class(
                          'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F3EFE8]'
                        )
                        .on('click', HomePageMessage.OpenedNewEvent({ dateIso: todayIso }))
                        .children('+ Schedule something')
                    )
                : h.ul.class('flex flex-col gap-2.5').children(
                    Arr.map(todayEvents, (event) => {
                      const accent = primaryAccentForEvent({ event, members })
                      const eventMembers = resolveEventMembers({ event, members })
                      return h.li.key(event.id).children(
                        h.button
                          .attr('type', 'button')
                          .class(
                            'touch-target flex w-full items-start justify-between gap-3 rounded-xl border border-[#E7E2D8] bg-[#FAF8F5] px-4 py-3 text-left hover:border-[#D3CAB9] hover:bg-[#FFFFFF]'
                          )
                          .style({ borderLeftWidth: '4px', borderLeftColor: accent.dotHex })
                          .on('click', HomePageMessage.OpenedEditEvent({ event }))
                          .children(
                            h.div
                              .class('flex flex-col gap-0.5')
                              .children(
                                h.span.class('text-sm font-semibold text-[#18181B]').children(event.title),
                                h.span
                                  .class('font-mono-tabular text-xs text-[#52525B]')
                                  .children(formatTimeRange({ event, offsetMinutes })),
                                Str.isNonEmpty(event.location) &&
                                  h.span.class('text-xs text-[#71717A]').children(event.location)
                              ),
                            h.div.class('flex shrink-0 items-center gap-1.5 pt-0.5').children(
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
          h.section
            .class('paper-card flex flex-col gap-3 p-5')
            .attr('aria-label', 'Next 7 days')
            .children(
              h.div.class('flex items-center justify-between gap-3').children(
                h.h2.class('text-base font-semibold tracking-tight text-[#18181B]').children('Next 7 Days'),
                h.a
                  .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'week', date: todayIso } })))
                  .class(
                    'touch-target inline-flex items-center rounded-lg px-3 py-2 text-xs font-medium text-[#52525B] hover:bg-[#F3EFE8] hover:text-[#18181B]'
                  )
                  .children('Full week')
              ),
              h.ul.class('divide-y divide-[#E7E2D8]').children(
                Arr.map(upcomingDates, (dateIso) => {
                  const dayParts = formatDayShort(dateIso)
                  const dayEvents = eventsForDate({ events, dateIso, offsetMinutes })
                  return h.li
                    .key(dateIso)
                    .class('flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1')
                    .children(
                      h.a
                        .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'day', date: dateIso } })))
                        .class('touch-target flex min-w-[84px] flex-col justify-center rounded-lg pr-2 hover:underline')
                        .children(
                          h.span
                            .class('font-mono-tabular text-xs font-semibold uppercase text-[#71717A]')
                            .children(dayParts.weekday),
                          h.span
                            .class('text-sm font-medium text-[#18181B]')
                            .children(`${dayParts.month} ${dayParts.day}`)
                        ),
                      h.div.class('flex flex-1 flex-wrap items-center gap-2 pt-1').children(
                        Arr.length(dayEvents) === 0
                          ? h.span.class('text-xs text-[#71717A]').children('Open day')
                          : Arr.map(dayEvents, (event) => {
                              const accent = primaryAccentForEvent({ event, members })
                              return h.button
                                .key(event.id)
                                .attr('type', 'button')
                                .class(
                                  'touch-target inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs font-medium'
                                )
                                .style({
                                  backgroundColor: accent.badgeBg,
                                  borderColor: accent.borderHex,
                                  color: accent.badgeText,
                                })
                                .on('click', HomePageMessage.OpenedEditEvent({ event }))
                                .children(
                                  h.span
                                    .class('h-2 w-2 shrink-0 rounded-full')
                                    .style({ backgroundColor: accent.dotHex }),
                                  h.span.children(event.title)
                                )
                            })
                      ),
                      h.button
                        .attr('type', 'button')
                        .attr('aria-label', `Add event on ${dateIso}`)
                        .class(
                          'touch-target inline-flex shrink-0 items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-2.5 text-sm font-medium text-[#52525B] hover:bg-[#F3EFE8] hover:text-[#18181B]'
                        )
                        .on('click', HomePageMessage.OpenedNewEvent({ dateIso }))
                        .children('+')
                    )
                })
              )
            )
        ),
        h.div.class('lg:col-span-5').children(
          InkScratchpad(h, {
            key: todayIso,
            props: {
              dateIso: todayIso,
              heading: "Today's Ink Scratchpad",
              compact: true,
            },
          })
        )
      ),
      PinnedChecklists(h, { props: { todayIso, highContrast: false, showManageLink: true, compact: false } }),
      modalNode
    )

    return renderAppShell({
      h,
      active: 'home',
      hubTitle: Option.fromNullishOr(bootstrap?.settings.hubTitle),
      subtitle: 'Home & Daily Desk',
      content,
    })
  },
})
