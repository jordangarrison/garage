import type { Html } from '@effect/ui/html'
import { formatDollars, nextPiece, upcomingPieces } from '@garage/planner'
import type { PlannerProject, PlannerSnapshot } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { pocketCard } from '../components/PocketCard.js'
import type { OpenPiece } from '../components/PocketCard.js'
import { AppRoute, projectPath } from '../routes.js'
import { leaf, piecePills, progressTrack, section, statusDot } from '../view-helpers.js'

const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

const projectCard = <Msg>(h: Html.H<Msg>, project: PlannerProject) => {
  const next = Option.getOrUndefined(nextPiece(project.pieces))
  return h.a
    .class('project-card')
    .attr('href', projectPath({ id: project.id }))
    .children(
      h.div.class('pc-head').children(leaf(h)(project.color), h.span.class('pc-name').children(project.name)),
      h.div.class('pc-shape').children(project.shape),
      progressTrack(h)(project),
      h.div
        .class('pc-foot')
        .children(
          h.span.class('pc-next').children(`Next: ${next?.title ?? '—'}`),
          h.span.class('pc-committed').children(formatDollars(project.totalBudget))
        )
    )
}

export const HomePage =
  <Msg>(h: Html.H<Msg>) =>
  (snapshot: PlannerSnapshot, nowMs: number, capture: Msg, onOpenPiece: OpenPiece<Msg>) => {
    const { projects, money, pockets } = snapshot
    const active = Arr.filter(projects, (project) => project.status === 'in-progress' || project.status === 'ready')
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23' }).format(nowMs))
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
    return h.div.class('pad home-content').children(
      h.header
        .class('home-head')
        .children(
          h.div.children(
            h.h1.class('greeting').children(`${greeting}, Mikayla`),
            h.div
              .class('subtle-mono')
              .children(
                `${Str.toUpperCase(dateLabel.format(nowMs))} · ${active.length} ${active.length === 1 ? 'PROJECT' : 'PROJECTS'} IN MOTION`
              )
          )
        ),
      h.button
        .class('capture-bar')
        .attr('type', 'button')
        .on('click', capture)
        .children(
          leaf(h)('transparent', 'ring'),
          h.span.class('ph').children('Jot a piece, a note, a cost… just start typing'),
          h.kbd.class('kbd').children('⌘N')
        ),
      h.div.class('home-grid').children(
        h.div.class('col').children(
          section(h)(
            'Up next',
            'the next approachable pieces, across everything',
            h.div.class('upnext-list').children(
              ...Arr.map(upcomingPieces(projects), ({ project, piece }) =>
                h.a
                  .class('upnext-item')
                  .attr('href', projectPath({ id: project.id, piece: piece.id }))
                  .children(
                    statusDot(h)(piece.status),
                    h.div
                      .class('upnext-body')
                      .children(
                        h.div.class('proj-label').style({ color: project.color }).children(project.name),
                        h.div.class('piece-name').children(piece.title)
                      ),
                    ...piecePills(h)(piece, 'compact')
                  )
              ),
              active.length === 0 && h.p.children('No pieces up next. Capture one to get started.')
            )
          ),
          section(h)(
            'Active projects',
            'where each one stands',
            h.div.class('projects-grid').children(...Arr.map(active, (project) => projectCard(h, project)))
          )
        ),
        h.aside
          .class('rail')
          .children(
            h.div
              .class('money-card')
              .children(
                h.div
                  .class('mc-head')
                  .children(h.h2.class('mc-title').children('The money picture'), h.span.class('mc-led')),
                h.div.class('mc-label').children('CASH ON HAND'),
                h.div.class('mc-cash').children(formatDollars(money.cashOnHand)),
                h.div
                  .class('mc-row')
                  .children(
                    h.div.children(
                      h.div.class('mc-label').children('MONTHLY FLOW'),
                      h.div.class('mc-num mc-pos').children(`+${formatDollars(money.avgMonthlyFlow)}`)
                    ),
                    h.div.children(
                      h.div.class('mc-label').children('COMMITTED NOW'),
                      h.div.class('mc-num mc-neu').children(formatDollars(money.committedSpend))
                    )
                  ),
                h
                  .el('svg')
                  .attr('class', 'spark')
                  .attr('viewBox', '0 0 280 46')
                  .attr('aria-hidden', 'true')
                  .children(
                    h
                      .el('polyline')
                      .attr('points', '0,38 40,32 80,34 120,12 160,26 200,22 240,28 280,24')
                      .attr('fill', 'none')
                      .attr('stroke', '#a9bb83')
                      .attr('stroke-width', '2')
                      .attr('stroke-linecap', 'round')
                      .attr('stroke-linejoin', 'round')
                  ),
                h.a.class('open-btn').attr('href', AppRoute.print(AppRoute.Money())).children('Open money →')
              ),
            h.div
              .class('pockets-card')
              .children(
                h.h2.class('pockets-title').children('Time pockets'),
                h.div
                  .class('pockets-list')
                  .children(
                    ...Arr.map(Arr.take(pockets, 3), (pocket) =>
                      pocketCard(h)(
                        pocket,
                        'pocket',
                        onOpenPiece,
                        h.span.class('dur').children(pocket.duration),
                        h.span
                          .class('pocket-body')
                          .children(
                            h.span.class('when').children(pocket.whenLabel),
                            h.span.class('fit').children(`could fit · ${pocket.fit}`)
                          ),
                        pocket.source === 'calendar' && h.span.class('calendar-pill').children('Calendar')
                      )
                    )
                  ),
                h.a.class('ghost-btn').attr('href', AppRoute.print(AppRoute.Time())).children('Open time →')
              )
          )
      )
    )
  }
