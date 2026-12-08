import type { Html } from '@effect/ui/html'
import { effortLabel, formatDollars, nextPiece, projectProgress } from '@garage/planner'
import type { PlannerDoc, PlannerProject } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import { PieceDrawer } from '../components/PieceDrawer.js'
import { AppRoute, documentsPath, projectPath } from '../routes.js'
import { leaf, piecePills, statusDot, statusPill } from '../view-helpers.js'

const moneyPath = AppRoute.print(AppRoute.Money())
const timePath = AppRoute.print(AppRoute.Time())
const projectsPath = AppRoute.print(AppRoute.Projects())

const stat = <Msg>(h: Html.H<Msg>, label: string, value: string, sub: string, href?: string, compact = false) =>
  h.a
    .class('card pd-stat', href !== undefined && 'pd-stat-link')
    .attr('href', href)
    .children(
      h.div.class('pd-stat-k').children(label),
      h.div.class('pd-stat-v', compact && 'pd-stat-vs').children(value),
      h.div.class('pd-stat-sub').children(sub)
    )

const fact = <Msg>(h: Html.H<Msg>, label: string, value: string, muted = false) =>
  h.div
    .class('pd-money-row')
    .children(
      h.span.class('pd-money-label').children(label),
      h.span.class('pd-money-val', muted && 'pd-money-muted').children(value)
    )

export const ProjectDetailPage =
  <Msg>(h: Html.H<Msg>) =>
  (
    selected: Option.Option<PlannerProject>,
    docs: ReadonlyArray<PlannerDoc>,
    pieceId: Option.Option<string>,
    close: Msg,
    newDocument: Msg
  ) => {
    const back = h.a.class('pd-back').attr('href', projectsPath).children('← Projects')
    if (Option.isNone(selected)) {
      return h.div.class('pad screen').children(back, h.h1.class('screen-title').children('Project not found'))
    }
    const project = selected.value
    const next = Option.getOrUndefined(nextPiece(project.pieces))
    const { done, total } = projectProgress(project)
    const piece = Arr.findFirst(project.pieces, (candidate) => Option.contains(pieceId, candidate.id)).pipe(
      Option.getOrUndefined
    )
    const docPieces = Arr.filter(
      project.pieces,
      (candidate) => candidate.docIds.length > 0 || candidate.docTitle !== undefined
    )
    const gates = Arr.filter(project.pieces, (candidate) => candidate.gate !== undefined)
    const schedules = Arr.filter(project.pieces, (candidate) => candidate.schedule !== undefined)
    const projectDocs = Arr.filter(
      docs,
      (doc) => doc.projectId === project.id || Arr.some(docPieces, (entry) => Arr.contains(entry.docIds, doc.id))
    )
    const unavailableDocPieces = Arr.filter(
      docPieces,
      (entry) => entry.docTitle !== undefined && !Arr.some(projectDocs, (doc) => Arr.contains(entry.docIds, doc.id))
    )
    return h.div.class('pad screen').children(
      back,
      h.header
        .class('pd-h')
        .children(
          leaf(h)(project.color),
          h.h1.class('pd-name').children(project.name),
          h.span.class('pd-shape').children(project.shape)
        ),
      h.p.class('pd-blurb').children(project.notes),
      h.div
        .class('pd-stats')
        .children(
          stat(h, 'PIECES', String(total), `${done} done`),
          stat(
            h,
            'UP NEXT',
            next?.title ?? '—',
            next === undefined ? '' : effortLabel(next.effort),
            next === undefined ? undefined : projectPath({ id: project.id, piece: next.id }),
            true
          ),
          stat(h, 'COMMITTED', formatDollars(project.totalBudget), 'this project →', moneyPath),
          stat(
            h,
            'DOCUMENTS',
            String(projectDocs.length + unavailableDocPieces.length),
            'linked notes →',
            documentsPath(projectDocs[0]?.id)
          )
        ),
      h.div.class('pd-grid').children(
        h.section.children(
          h.h2.class('pd-pieces-title').children('Pieces'),
          h.div.class('pd-pieces').children(
            ...Arr.map(project.pieces, (candidate) =>
              h.a
                .class('card pd-piece')
                .attr('href', projectPath({ id: project.id, piece: candidate.id }))
                .children(
                  h.div
                    .class('pd-piece-top')
                    .children(
                      statusDot(h)(candidate.status),
                      h.span.class('pd-piece-name').children(candidate.title),
                      statusPill(h)(candidate.status)
                    ),
                  h.div.class('pd-piece-pills').children(...piecePills(h)(candidate, 'detail'))
                )
            )
          )
        ),
        h.aside.class('pd-rail').children(
          h.div
            .class('card pd-rail-card')
            .children(
              h.a.class('pd-rail-k').attr('href', moneyPath).children('MONEY · THIS PROJECT →'),
              fact(h, 'Committed', formatDollars(project.totalBudget)),
              fact(h, 'Spent to date', formatDollars(project.spent), true),
              project.monthlyImpact !== undefined && fact(h, 'Monthly impact', formatDollars(project.monthlyImpact)),
              project.costNote !== undefined && h.p.class('pd-note').children(project.costNote),
              h.a.class('pd-rail-k').attr('href', timePath).children('TIME · THIS PROJECT →'),
              fact(h, 'Scheduled pieces', String(schedules.length), true)
            ),
          h.div.class('card pd-rail-card').children(
            h.h2.class('pd-rail-k').children('LINKED DOCUMENTS'),
            h.div.class('pd-docs').children(
              h.button.class('edit-button').attr('type', 'button').on('click', newDocument).children('+ New document'),
              ...Arr.map(projectDocs, (doc) =>
                h.a
                  .class('pd-doc-row')
                  .attr('href', documentsPath(doc.id))
                  .children(h.span.class('pd-doc-icon'), doc.title)
              ),
              ...Arr.map(unavailableDocPieces, (entry) =>
                h.div.class('pd-doc-row').children(h.span.class('pd-doc-icon'), entry.docTitle)
              ),
              gates.length > 0 &&
                h.div.class('pd-gates').children(
                  h.h3.class('pd-gates-k').children('SOFT GATES'),
                  h.div.class('pd-gates-list').children(
                    ...Arr.map(gates, (candidate) =>
                      h.a
                        .class('pd-gate-line')
                        .attr('href', projectPath({ id: project.id, piece: candidate.id }))
                        .children(
                          `⤬ ${candidate.gate ?? ''} `,
                          h.span.class('pd-gate-name').children(`— ${candidate.title}`)
                        )
                    )
                  )
                )
            )
          )
        )
      ),
      piece !== undefined &&
        PieceDrawer(h, {
          key: piece.id,
          props: {
            piece,
            projectName: project.name,
            projectColor: project.color,
            docs: Arr.filter(docs, (doc) => Arr.contains(piece.docIds, doc.id)),
          },
          onEmit: () => close,
        })
    )
  }
