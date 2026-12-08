import type { Html } from '@effect/ui/html'
import { formatDollars, nextPiece, projectProgress } from '@garage/planner'
import type { PlannerProject } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import { projectPath } from '../routes.js'
import { progressTrack, statusPill } from '../view-helpers.js'

export const ProjectsPage =
  <Msg>(h: Html.H<Msg>) =>
  (projects: ReadonlyArray<PlannerProject>, openDuplicate: Msg) =>
    h.div.class('pad screen').children(
      h.div.class('pj-head').children(
        h.h1.class('screen-title').children('Projects'),
        h.button
          .class('pj-new')
          .attr('type', 'button')
          .disabled(projects.length === 0)
          .on('click', openDuplicate)
          .children(h.span.class('pj-plus').children('+'), 'New — duplicate & tweak')
      ),
      h.p
        .class('screen-sub')
        .children(
          'Every project, its status, and the next piece on each. One flexible primitive — four very different shapes.'
        ),
      projects.length === 0 && h.p.children('Capture a piece to start your first project.'),
      h.div.class('pj-grid').children(
        ...Arr.map(projects, (project) => {
          const { done, total } = projectProgress(project)
          const next = Option.getOrUndefined(nextPiece(project.pieces))
          return h.a
            .class('pj-card')
            .attr('href', projectPath({ id: project.id }))
            .children(
              h.div.class('pj-accent').style({ background: project.color }),
              h.div
                .class('pj-body')
                .children(
                  h.div
                    .class('pj-row')
                    .children(
                      h.h2.class('pj-name').children(project.name),
                      h.span.class('pj-shape').children(project.shape)
                    ),
                  h.div.class('pj-meta').children(statusPill(h)(project.status, project.statusLabel)),
                  h.p.class('pj-blurb').children(project.notes),
                  progressTrack(h)(project, true),
                  h.div
                    .class('pj-foot')
                    .children(
                      h.span.class('pj-count').children(`${total} pieces · ${done} done`),
                      h.span
                        .class('pj-committed')
                        .children(`${formatDollars(project.spent)} / ${formatDollars(project.totalBudget)}`),
                      h.span.class('pj-next').children(`→ ${next?.title ?? '—'}`)
                    )
                )
            )
        })
      )
    )
