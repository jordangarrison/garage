import { Command, Head, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarEvent } from '@garage/calendar'
import { EffectiveTheme, paletteLabels, screenColorSwatches, ThemePreference } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetBootstrap, ListEvents, ListSources, UpdateHubSettingsCommand } from '../api.js'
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
import { accentForSource } from '../calendar-source.js'
import { renderAppShell } from '../components/AppShell.js'
import { EventModal, EventModalEvents } from '../components/EventModal.js'
import { InkScratchpad } from '../components/InkScratchpad.js'
import { renderMemberAvatars } from '../components/MemberAvatars.js'
import { PinnedChecklists } from '../components/PinnedChecklists.js'
import { AppRoute } from '../routes.js'
import { HubSettings } from '../rpc.js'
import { ThemeEvents } from '../theme.js'

export const HomePageMessage = UiSchema.TaggedEnum({
  AppearanceChanged: { preference: ThemePreference },
  OpenedNewEvent: { dateIso: Schema.String },
  OpenedEditEvent: { event: CalendarEvent },
  ClosedModal: {},
  ScreenColorPicked: { settings: HubSettings },
  ScreenColorSaved: {},
  ScreenColorFailed: {},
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
    preference: ThemePreference,
    effectiveTheme: EffectiveTheme,
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
    timezone: Schema.String,
    clockFormat: HubSettings.fields.clockFormat,
  }),
  model: Schema.Struct({
    modal: ModalState,
    colorFailed: Schema.Boolean,
  }),
  message: HomePageMessage,
  events: ThemeEvents,
  queries: {
    bootstrap: {
      query: GetBootstrap,
      args: () => ({}),
    },
    events: {
      query: ListEvents,
      args: ({ props }) => homeRange(props.todayIso),
    },
    sources: { query: ListSources, args: () => ({}) },
  },
}).make({
  init: () => ({
    modal: Closed.make({}),
    colorFailed: false,
  }),
  update: ($, message) =>
    HomePageMessage.match(message, {
      AppearanceChanged: ({ preference }) => $.emit(ThemeEvents.PreferenceChanged({ preference })),
      OpenedNewEvent: ({ dateIso }) => $.evolve({ modal: Creating.make({ dateIso }) }),
      OpenedEditEvent: ({ event }) => $.evolve({ modal: Editing.make({ event }) }),
      ClosedModal: () => $.evolve({ modal: Closed.make({}) }),
      ScreenColorPicked: ({ settings }) =>
        $.evolve({ colorFailed: false }).run(
          UpdateHubSettingsCommand.make(settings).pipe(
            Command.match({
              onSuccess: () => HomePageMessage.ScreenColorSaved(),
              onFailure: () => HomePageMessage.ScreenColorFailed(),
            }),
            Command.afterRefetch('5 seconds')
          )
        ),
      ScreenColorSaved: () => $.model,
      ScreenColorFailed: () => $.evolve({ colorFailed: true }),
    }),
  head: () => [Head.title('Home')],
  view: (h, model) => {
    const todayIso = h.props.todayIso
    const { offsetMinutes, timezone, clockFormat } = h.props
    const time = { offsetMinutes, timezone, clockFormat }
    const bootstrap = Predicate.isTagged(h.queries.bootstrap, 'Success') ? h.queries.bootstrap.value : undefined
    const members = bootstrap?.members ?? []
    const sources = Predicate.isTagged(h.queries.sources, 'Success') ? h.queries.sources.value : []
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

    const todayEvents = eventsForDate({ events, dateIso: todayIso, ...time })
    const upcomingDates = nextDaysIso({ startDateIso: addDaysIso({ dateIso: todayIso, deltaDays: 1 }), count: 7 })
    const upcomingCount = Arr.reduce(
      upcomingDates,
      0,
      (acc, dateIso) => acc + Arr.length(eventsForDate({ events, dateIso, ...time }))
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
            timezone,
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
            timezone,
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
                .class('font-mono-tabular text-xs font-medium uppercase tracking-widest text-muted')
                .children('Today'),
              h.h1
                .class('text-2xl font-semibold tracking-tight text-ink sm:text-3xl')
                .children(formatDayLong(todayIso)),
              h.div
                .class('mt-1 flex flex-wrap items-center gap-3 text-sm text-secondary')
                .children(
                  h.span
                    .class('font-mono-tabular rounded-full border border-rule bg-canvas px-3 py-1 text-xs')
                    .children(
                      `${String(Arr.length(todayEvents))} ${Arr.length(todayEvents) === 1 ? 'event' : 'events'} today`
                    ),
                  h.span
                    .class('font-mono-tabular rounded-full border border-rule bg-canvas px-3 py-1 text-xs')
                    .children(`${String(upcomingCount)} in next 7 days`)
                )
            ),
          h.div.class('flex flex-wrap items-center gap-2.5').children(
            h.button
              .attr('type', 'button')
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl bg-action px-5 py-2.5 text-sm font-medium text-on-action hover:bg-action-hover'
              )
              .on('click', HomePageMessage.OpenedNewEvent({ dateIso: todayIso }))
              .children('+ Add Event'),
            h.a
              .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'week', date: todayIso } })))
              .class(
                'touch-target inline-flex items-center justify-center rounded-xl border border-rule bg-paper px-4 py-2.5 text-sm font-medium text-ink hover:bg-surface'
              )
              .children('Open Calendar')
          )
        ),
      bootstrap !== undefined &&
        h.section
          .class('paper-card flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3')
          .attr('aria-labelledby', 'screen-colors')
          .children(
            h.h2.id('screen-colors').class('text-sm font-semibold').children('Screen Colors'),
            h.div.class('flex flex-wrap gap-1.5').children(
              Arr.map(screenColorSwatches, ({ preset, color }) => {
                const selected = bootstrap.settings.themePreset === preset
                return h.button
                  .key(preset)
                  .attr('type', 'button')
                  .attr('aria-label', paletteLabels[preset])
                  .attr('title', paletteLabels[preset])
                  .attr('aria-pressed', selected ? 'true' : 'false')
                  .class(
                    'touch-target grid cursor-pointer place-items-center rounded-full border-2 disabled:cursor-wait',
                    selected ? 'border-ink' : 'border-transparent hover:border-rule-strong'
                  )
                  .disabled(h.isRunning(UpdateHubSettingsCommand))
                  .on(
                    'click',
                    HomePageMessage.ScreenColorPicked({ settings: { ...bootstrap.settings, themePreset: preset } })
                  )
                  .children(
                    h.span.class('size-8 rounded-full border border-black/15').style({ backgroundColor: color })
                  )
              })
            ),
            model.colorFailed &&
              h.p
                .attr('role', 'alert')
                .class('text-sm text-danger')
                .children('Could not change the screen color. Try again.')
          ),
      Option.match(eventsError, {
        onNone: () => false,
        onSome: (err) =>
          h.div
            .attr('role', 'status')
            .class('rounded-xl border border-danger-rule bg-danger-surface px-4 py-3 text-sm text-danger')
            .children(err),
      }),
      h.div.class('grid grid-cols-1 gap-6 lg:grid-cols-12').children(
        h.div.class('flex flex-col gap-6 lg:col-span-7').children(
          h.section
            .class('paper-card flex flex-col gap-4 p-5')
            .attr('aria-label', "Today's schedule")
            .children(
              h.div.class('flex items-center justify-between gap-3').children(
                h.h2.class('text-base font-semibold tracking-tight text-ink').children("Today's Schedule"),
                h.a
                  .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'day', date: todayIso } })))
                  .class(
                    'touch-target inline-flex items-center rounded-lg px-3 py-2 text-xs font-medium text-secondary hover:bg-surface hover:text-ink'
                  )
                  .children('Day view')
              ),
              Arr.length(todayEvents) === 0
                ? h.div
                    .class(
                      'paper-inset flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center'
                    )
                    .children(
                      h.p.class('text-sm text-secondary').children('Your schedule is clear for the rest of today.'),
                      h.button
                        .attr('type', 'button')
                        .class(
                          'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-paper px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface'
                        )
                        .on('click', HomePageMessage.OpenedNewEvent({ dateIso: todayIso }))
                        .children('+ Schedule something')
                    )
                : h.ul.class('flex flex-col gap-2.5').children(
                    Arr.map(todayEvents, (event) => {
                      const accent = accentForSource({ sourceId: event.sourceId, sources })
                      return h.li.key(event.id).children(
                        h.button
                          .attr('type', 'button')
                          .class(
                            'touch-target flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-xl border border-rule bg-canvas px-4 py-3 text-left hover:border-rule-strong hover:bg-paper'
                          )
                          .style({ borderLeftWidth: '4px', borderLeftColor: accent.dot })
                          .on('click', HomePageMessage.OpenedEditEvent({ event }))
                          .children(
                            h.div
                              .class('flex flex-col gap-0.5')
                              .children(
                                h.span.class('text-sm font-semibold text-ink').children(event.title),
                                h.span
                                  .class('font-mono-tabular text-xs text-secondary')
                                  .children(formatTimeRange({ event, ...time })),
                                Str.isNonEmpty(event.location) &&
                                  h.span.class('text-xs text-muted').children(event.location)
                              ),
                            renderMemberAvatars({ h, event, members })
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
                h.h2.class('text-base font-semibold tracking-tight text-ink').children('Next 7 Days'),
                h.a
                  .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'week', date: todayIso } })))
                  .class(
                    'touch-target inline-flex items-center rounded-lg px-3 py-2 text-xs font-medium text-secondary hover:bg-surface hover:text-ink'
                  )
                  .children('Full week')
              ),
              h.ul.class('divide-y divide-rule').children(
                Arr.map(upcomingDates, (dateIso) => {
                  const dayParts = formatDayShort(dateIso)
                  const dayEvents = eventsForDate({ events, dateIso, ...time })
                  return h.li
                    .key(dateIso)
                    .class('flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1')
                    .children(
                      h.a
                        .attr('href', AppRoute.print(AppRoute.Calendar({ search: { view: 'day', date: dateIso } })))
                        .class('touch-target flex min-w-[84px] flex-col justify-center rounded-lg pr-2 hover:underline')
                        .children(
                          h.span
                            .class('font-mono-tabular text-xs font-semibold uppercase text-muted')
                            .children(dayParts.weekday),
                          h.span.class('text-sm font-medium text-ink').children(`${dayParts.month} ${dayParts.day}`)
                        ),
                      h.div.class('flex flex-1 flex-wrap items-center gap-2 pt-1').children(
                        Arr.length(dayEvents) === 0
                          ? h.span.class('text-xs text-muted').children('Open day')
                          : Arr.map(dayEvents, (event) => {
                              const accent = accentForSource({ sourceId: event.sourceId, sources })
                              return h.button
                                .key(event.id)
                                .attr('type', 'button')
                                .class(
                                  'touch-target inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border px-3 py-1.5 text-left text-xs font-medium'
                                )
                                .style({
                                  backgroundColor: accent.background,
                                  borderColor: accent.border,
                                  borderLeftWidth: '3px',
                                  borderLeftColor: accent.dot,
                                  color: accent.foreground,
                                })
                                .on('click', HomePageMessage.OpenedEditEvent({ event }))
                                .children(
                                  h.span.class('min-w-0 break-words').children(event.title),
                                  renderMemberAvatars({ h, event, members })
                                )
                            })
                      ),
                      h.button
                        .attr('type', 'button')
                        .attr('aria-label', `Add event on ${dateIso}`)
                        .class(
                          'touch-target inline-flex shrink-0 items-center justify-center rounded-lg border border-rule bg-paper px-2.5 text-sm font-medium text-secondary hover:bg-surface hover:text-ink'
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
              effectiveTheme: h.props.effectiveTheme,
            },
          })
        )
      ),
      PinnedChecklists(h, { props: { todayIso } }),
      modalNode
    )

    return renderAppShell({
      h,
      active: 'home',
      hubTitle: Option.fromNullishOr(bootstrap?.settings.hubTitle),
      subtitle: 'Home & Daily Desk',
      preference: h.props.preference,
      changeTheme: (preference) => HomePageMessage.AppearanceChanged({ preference }),
      content,
    })
  },
})
