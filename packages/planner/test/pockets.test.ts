import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'

import { computeCalendarPockets } from '../src/index.js'
import type { PlannerCalendarEvent, PlannerPiece, PlannerProject } from '../src/index.js'

// Dec 5–8, 2025 is Friday through Monday. Timed events use local clock times.
// @effect-diagnostics-next-line globalDate:off -- Construct local wall times independently of Planner.
const local = (day: number, hour: number, minute = 0) => new Date(2025, 11, day, hour, minute).getTime()
const event = (startMs: number, endMs: number, allDay = false): PlannerCalendarEvent => ({
  id: `event-${startMs}`,
  title: 'Busy',
  startMs,
  endMs,
  allDay,
})
const piece = (title: string, effort: PlannerPiece['effort'], details: Partial<PlannerPiece> = {}): PlannerPiece => ({
  id: title,
  projectId: 'garden',
  title,
  effort,
  status: 'ready',
  tasks: [],
  docIds: [],
  ...details,
})
const garden = (...pieces: Array<PlannerPiece>): PlannerProject => ({
  id: 'garden',
  name: 'Front garden',
  shape: 'Repeatable deliverable',
  color: '#76855a',
  status: 'ready',
  statusLabel: 'Up next',
  totalBudget: 0,
  spent: 0,
  notes: '',
  pieces,
})

it('blocks local days by the UTC dates in an all-day event, excluding its end date', () => {
  const pockets = computeCalendarPockets({
    nowMs: local(5, 9),
    events: [event(Date.UTC(2025, 11, 6), Date.UTC(2025, 11, 8), true)],
    projects: [],
    horizonDays: 4,
  })
  assert.deepStrictEqual(
    Arr.map(pockets, ({ whenLabel }) => whenLabel),
    ['Today · 5:30–9:00 PM', 'Mon, Dec 8 · 5:30–9:00 PM']
  )
})

it('subtracts overlapping weekend events and drops fragments shorter than an hour', () => {
  const pockets = computeCalendarPockets({
    nowMs: local(6, 8),
    events: [
      event(local(6, 17, 15), local(6, 18)),
      event(local(6, 16, 30), local(6, 16, 45)),
      event(local(6, 10, 30), local(6, 11, 15)),
      event(local(6, 10), local(6, 11, 30)),
    ],
    projects: [],
    horizonDays: 1,
  })
  assert.deepStrictEqual(
    Arr.map(pockets, ({ startMs, endMs, whenLabel, duration }) => ({ startMs, endMs, whenLabel, duration })),
    [
      { startMs: local(6, 8, 30), endMs: local(6, 10), whenLabel: 'Today · 8:30–10:00 AM', duration: '1–2 hrs' },
      {
        startMs: local(6, 11, 30),
        endMs: local(6, 12, 30),
        whenLabel: 'Today · 11:30 AM–12:30 PM',
        duration: '1–2 hrs',
      },
      { startMs: local(6, 13), endMs: local(6, 16, 30), whenLabel: 'Today · 1:00–4:30 PM', duration: 'Half day' },
    ]
  )
})

it('merges a free weekend day and prefers a day piece over other efforts', () => {
  const [pocket, ...rest] = computeCalendarPockets({
    nowMs: local(5, 7),
    events: [event(local(5, 17), local(5, 21))],
    projects: [garden(piece('Buy soil', 'small'), piece('Build a bed', 'day'))],
    horizonDays: 2,
  })
  assert.deepStrictEqual(rest, [])
  assert.deepInclude(pocket, {
    source: 'calendar',
    whenLabel: 'Tomorrow · Full day',
    duration: 'Full day',
    fit: 'Build a bed',
    note: 'Front garden · fits A day',
    matchedPieceId: 'Build a bed',
    matchedProjectId: 'garden',
    startMs: local(6, 8, 30),
    endMs: local(6, 17, 30),
  })
})

it('rounds an elapsed weekday evening up to a quarter hour and fits a small piece', () => {
  const pockets = computeCalendarPockets({
    nowMs: local(8, 19, 8),
    events: [],
    projects: [garden(piece('Plan beds', 'multi-session'), piece('Buy soil', 'small'))],
    horizonDays: 1,
  })
  assert.lengthOf(pockets, 1)
  assert.deepInclude(pockets[0], {
    whenLabel: 'Today · 7:15–9:00 PM',
    startMs: local(8, 19, 15),
    matchedPieceId: 'Buy soil',
  })
})

it('distributes distinct fitting pieces across projects before reusing one, skipping scheduled, done and held pieces', () => {
  const pockets = computeCalendarPockets({
    nowMs: local(8, 9),
    events: [],
    projects: [
      garden(
        piece('Booked', 'half-day', { schedule: 'Tuesday' }),
        piece('Done', 'half-day', { status: 'done' }),
        piece('Held', 'half-day', { status: 'held' }),
        piece('Plant bulbs', 'half-day')
      ),
      {
        ...garden(piece('Sweep leaves', 'small', { projectId: 'leaves' })),
        id: 'leaves',
        name: 'Backyard leaves',
      },
    ],
    maxPockets: 3,
  })
  assert.deepStrictEqual(
    Arr.map(pockets, ({ matchedPieceId, matchedProjectId }) => [matchedPieceId, matchedProjectId]),
    [
      ['Plant bulbs', 'garden'],
      ['Sweep leaves', 'leaves'],
      ['Plant bulbs', 'garden'],
    ]
  )
})

it('does not merge weekend windows across a lunch event', () => {
  const pockets = computeCalendarPockets({
    nowMs: local(6, 7),
    events: [event(local(6, 12, 30), local(6, 13))],
    projects: [],
    horizonDays: 1,
  })
  assert.deepStrictEqual(
    Arr.map(pockets, ({ whenLabel, fit, matchedPieceId }) => [whenLabel, fit, matchedPieceId]),
    [
      ['Today · Morning', 'Open pocket', undefined],
      ['Today · Afternoon', 'Open pocket', undefined],
    ]
  )
})
