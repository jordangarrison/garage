import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import type { Effort, MoneySnapshot, PieceStatus, PlannerPiece, PlannerProject } from './schema.js'

const dollars = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

export const formatDollars = (amount: number) => `$${dollars.format(amount)}`

export const effortLabel = (effort: Effort) => {
  switch (effort) {
    case 'small':
      return 'Small'
    case 'half-day':
      return 'A few hrs'
    case 'day':
      return 'A day'
    case 'multi-session':
      return 'Multi-session'
  }
}

export const pieceStatusMeta = (status: PieceStatus) => {
  switch (status) {
    case 'done':
      return { label: 'Done', foreground: '#515d39', background: '#e9edde' }
    case 'in-progress':
      return { label: 'In progress', foreground: '#7d6320', background: '#f3ecd6' }
    case 'ready':
      return { label: 'Up next', foreground: '#5d5e51', background: '#efece2' }
    case 'held':
      return { label: 'Held', foreground: '#8c543a', background: '#f1e3d9' }
    case 'deferred':
      return { label: 'Someday', foreground: '#9b988a', background: '#f1efe6' }
  }
}

export const pieceTaskSummary = (piece: PlannerPiece) => ({
  done: Arr.filter(piece.tasks, (task) => task.done).length,
  total: piece.tasks.length,
})

export const projectProgress = (project: PlannerProject) => ({
  done: Arr.filter(project.pieces, (piece) => piece.status === 'done').length,
  total: project.pieces.length,
  estimate: project.progress,
})

export const nextPiece = (pieces: ReadonlyArray<PlannerPiece>) =>
  Arr.findFirst(pieces, (piece) => piece.status === 'in-progress').pipe(
    Option.orElse(() => Arr.findFirst(pieces, (piece) => piece.status === 'ready'))
  )

export const upcomingPieces = (projects: ReadonlyArray<PlannerProject>) => {
  const pairs = Arr.flatMap(projects, (project) => Arr.map(project.pieces, (piece) => ({ project, piece })))
  return Arr.take(
    [
      ...Arr.filter(pairs, ({ piece }) => piece.status === 'in-progress'),
      ...Arr.filter(pairs, ({ piece }) => piece.status === 'ready'),
    ],
    5
  )
}

export const spendSeries = (money: MoneySnapshot) =>
  Arr.map(money.months, (month) => ({
    label: month.label,
    amount: money.leverageSpread ? month.spread : month.oneTime,
  }))

export const summarizePieces = (pieces: ReadonlyArray<PlannerPiece>) => {
  const next = nextPiece(pieces)
  const status: PieceStatus = Option.isSome(next)
    ? next.value.status
    : Arr.some(pieces, (piece) => piece.status === 'held')
      ? 'held'
      : Arr.some(pieces, (piece) => piece.status === 'deferred')
        ? 'deferred'
        : pieces.length > 0
          ? 'done'
          : 'ready'
  const summary = { status, statusLabel: pieceStatusMeta(status).label }
  return Option.isSome(next) ? { ...summary, next: next.value.title } : summary
}

export const piecesByEffort = (projects: ReadonlyArray<PlannerProject>) => {
  const open = Arr.flatMap(projects, (project) => Arr.filter(project.pieces, (piece) => piece.status !== 'done'))
  const fit = (effort: Effort) =>
    Arr.take(
      Arr.filter(open, (piece) => piece.effort === effort),
      4
    )
  return [
    { label: 'SMALL — a pocket of minutes', pieces: fit('small') },
    { label: 'A FEW HOURS', pieces: fit('half-day') },
    { label: 'A DAY', pieces: fit('day') },
  ]
}
