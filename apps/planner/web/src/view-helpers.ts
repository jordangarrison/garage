import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { effortLabel, formatDollars, pieceStatusMeta, pieceTaskSummary, projectProgress } from '@garage/planner'
import type { PieceStatus, PlannerPiece, PlannerProject } from '@garage/planner'
import * as Arr from 'effect/Array'

export const leaf =
  <Msg>(h: Html.H<Msg>) =>
  (color: string, extra = '') =>
    h.span.class('leaf', extra).style({ background: color }).attr('aria-hidden', 'true')

const statusKey = {
  'in-progress': 'doing',
  ready: 'next',
  done: 'done',
  held: 'held',
  deferred: 'someday',
} satisfies Record<PieceStatus, string>

export const pill =
  <Msg>(h: Html.H<Msg>) =>
  (kind: string, label: string) =>
    h.span.class('pill', kind).children(label)
export const statusPill =
  <Msg>(h: Html.H<Msg>) =>
  (status: PieceStatus, label = pieceStatusMeta(status).label) =>
    pill(h)(`st-pill-${statusKey[status]}`, label)
export const statusDot =
  <Msg>(h: Html.H<Msg>) =>
  (status: PieceStatus) =>
    h.span.class('dot', `st-dot-${statusKey[status]}`).attr('aria-hidden', 'true')

export const section =
  <Msg>(h: Html.H<Msg>) =>
  (title: string, hint: string, body: View.Input<Msg>) =>
    h.section.children(
      h.div
        .class('section-head')
        .children(h.h2.class('section-title').children(title), h.span.class('section-hint').children(hint)),
      body
    )

export const piecePills =
  <Msg>(h: Html.H<Msg>) =>
  (piece: PlannerPiece, mode: 'compact' | 'detail' | 'drawer') => {
    const { done, total } = pieceTaskSummary(piece)
    return [
      mode === 'drawer' && statusPill(h)(piece.status),
      pill(h)('pill-effort', effortLabel(piece.effort)),
      piece.cost !== undefined && pill(h)('pill-cost', formatDollars(piece.cost)),
      mode === 'detail' && total > 0 && pill(h)('pill-tasks', `☑ ${done}/${total}`),
      mode !== 'drawer' && piece.gate !== undefined && pill(h)('pill-gate', `⤬ ${piece.gate}`),
      mode !== 'compact' && piece.schedule !== undefined && pill(h)('pill-sched', `◷ ${piece.schedule}`),
      mode !== 'compact' && piece.emergent === true && pill(h)('pill-emergent', 'emergent'),
    ]
  }

export const progressTrack =
  <Msg>(h: Html.H<Msg>) =>
  (project: PlannerProject, portfolio = false) => {
    const { done, total, estimate } = projectProgress(project)
    const percentage = Math.round(100 * (estimate ?? (total === 0 ? 0 : done / total)))
    return h.div
      .class(portfolio ? 'pj-track' : 'track')
      .attr('role', 'progressbar')
      .attr('aria-label', `${project.name} progress`)
      .attr('aria-valuenow', String(percentage))
      .children(
        h.div.class(portfolio ? 'pj-fill' : 'fill').style({ width: `${percentage}%`, background: project.color })
      )
  }

export const projectPieces = (projects: ReadonlyArray<PlannerProject>) =>
  Arr.flatMap(projects, (project) => Arr.map(project.pieces, (piece) => ({ project, piece })))

export const dialog =
  <Msg>(h: Html.H<Msg>) =>
  (name: string, close: Msg, body: View.Input<Msg>, drawer = false) =>
    h.dialog
      .class('dialog-shell')
      .modal(true)
      .attr('aria-label', name)
      .on('cancel', close)
      .on('close', close)
      .children(
        h.div.class(!drawer && 'overlay').children(
          h.button
            .class(drawer ? 'pd-scrim' : 'scrim')
            .attr('type', 'button')
            .attr('tabindex', '-1')
            .attr('aria-label', `Dismiss ${name}`)
            .on('click', close),
          body
        )
      )
