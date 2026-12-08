import type { Html } from '@effect/ui/html'
import { piecesByEffort } from '@garage/planner'
import type { PlannerCalendarEvent, PlannerSnapshot } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Fn from 'effect/Function'
import * as Str from 'effect/String'

import { pocketCard } from '../components/PocketCard.js'
import type { OpenPiece } from '../components/PocketCard.js'
import { projectPath } from '../routes.js'
import { projectPieces } from '../view-helpers.js'

const dayOptions: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }
const localDay = new Intl.DateTimeFormat('en-US', dayOptions)
// Calendar dates for all-day events are encoded at UTC midnight.
const calendarDay = new Intl.DateTimeFormat('en-US', { ...dayOptions, timeZone: 'UTC' })
const localTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })

const eventWhen = ({ startMs, endMs, allDay }: PlannerCalendarEvent) => {
  if (allDay) {
    return `${calendarDay.format(startMs)} · All day`
  }
  const startDay = localDay.format(startMs)
  const endDay = localDay.format(endMs)
  const times =
    startDay === endDay
      ? Fn.pipe(localTime.formatRange(startMs, endMs), Str.replace(/\s*–\s*/u, '–'), Str.replaceAll(/\s/gu, ' '))
      : `${localTime.format(startMs)} – ${endDay} · ${localTime.format(endMs)}`
  return `${startDay} · ${times}`
}

const calendarPanel = <Msg>(h: Html.H<Msg>, events: PlannerSnapshot['calendarEvents']) =>
  h.section.class('card tm-panel tm-calendar').children(
    h.h2.class('tm-panel-title').children('On your calendar'),
    events.length === 0
      ? h.p.class('tm-calendar-note').children('No upcoming calendar events this week — all windows open')
      : h.ul.class('tm-calendar-list').children(
          ...Arr.map(
            Arr.take(
              [...events].sort((a, b) => a.startMs - b.startMs),
              10
            ),
            (event) =>
              h.li
                .class('tm-calendar-event')
                .children(
                  h.span.class('tm-calendar-when').children(eventWhen(event)),
                  h.span.class('tm-calendar-name').children(event.title)
                )
          )
        )
  )

export const TimePage =
  <Msg>(h: Html.H<Msg>) =>
  ({ pockets, projects, calendarEvents }: PlannerSnapshot, onOpenPiece: OpenPiece<Msg>) => {
    const eventCount = calendarEvents.length
    const live = eventCount > 0 || Arr.some(pockets, (pocket) => pocket.source === 'calendar')
    const pairs = projectPieces(projects)
    const scheduled = Arr.filter(pairs, ({ piece }) => piece.schedule !== undefined && piece.status !== 'done')
    const groups = [
      ...piecesByEffort(projects),
      {
        label: 'MULTI-SESSION',
        pieces: Arr.take(
          Arr.flatMap(pairs, ({ piece }) =>
            piece.effort === 'multi-session' && piece.status !== 'done' ? [piece] : []
          ),
          4
        ),
      },
    ]
    return h.div.class('pad screen').children(
      h.h1.class('screen-title').children('Time'),
      h.p
        .class('screen-sub')
        .children(
          'Pieces are sized by effort and fit into whatever pocket exists. Scheduling is optional — only when you want it placed in time.'
        ),
      h.div
        .class('tm-pockets-heading')
        .children(
          h.h2.class('tm-pockets-title').children('Open pockets'),
          live &&
            h.span
              .class('calendar-pill tm-live')
              .children(`Live from Calendar · ${eventCount} ${eventCount === 1 ? 'event' : 'events'} this week`)
        ),
      h.div
        .class('tm-pockets-grid')
        .children(
          ...Arr.map(pockets, (pocket) =>
            pocketCard(h)(
              pocket,
              'card tm-pocket',
              onOpenPiece,
              h.span
                .class('tm-pocket-head')
                .children(
                  h.span.class('tm-pocket-when').children(pocket.whenLabel),
                  h.span.class('tm-pocket-dur').children(pocket.duration)
                ),
              h.span.class('tm-could').children('COULD FIT'),
              h.span
                .class('tm-fit-row')
                .children(
                  h.span.class('tm-fit-dot').style({ background: pocket.color ?? 'var(--olive)' }),
                  h.span
                    .class('tm-fit-body')
                    .children(
                      h.span.class('tm-fit-name').children(pocket.fit),
                      h.span.class('tm-fit-proj').children(pocket.note)
                    )
                )
            )
          )
        ),
      h.div.class('tm-grid').children(
        h.section.class('card tm-panel').children(
          h.h2.class('tm-panel-title').children('Scheduled'),
          ...Arr.map(scheduled, ({ project, piece }) =>
            h.a
              .class('tm-sched-row')
              .attr('href', projectPath({ id: project.id, piece: piece.id }))
              .children(
                h.div.class('tm-sched-date').children(piece.schedule),
                h.div
                  .class('tm-sched-body')
                  .children(
                    h.div.class('tm-sched-name').children(piece.title),
                    h.div.class('tm-sched-proj').children(project.name)
                  )
              )
          ),
          h.p
            .class('tm-unsched-note')
            .children(
              scheduled.length === 0
                ? 'Nothing scheduled yet.'
                : 'Everything else stays unscheduled — sized by effort, ready to drop into a pocket.'
            )
        ),
        h.section.class('card tm-panel').children(
          h.h2.class('tm-panel-title').children('Fit by effort'),
          h.div.class('tm-effort-list').children(
            ...Arr.map(groups, (group) =>
              h.div.children(
                h.h3.class('tm-effort-label').children(group.label),
                h.div.class('tm-chip-row').children(
                  ...Arr.map(group.pieces, (piece) =>
                    h.a
                      .class('tm-chip')
                      .attr('href', projectPath({ id: piece.projectId, piece: piece.id }))
                      .children(piece.title)
                  ),
                  group.pieces.length === 0 && h.span.class('tm-unsched-note').children('No open pieces')
                )
              )
            )
          )
        ),
        calendarPanel(h, calendarEvents)
      )
    )
  }
