import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { effortLabel } from './helpers.js'
import type { Effort, PlannerCalendarEvent, PlannerPocket, PlannerProject } from './schema.js'

type TimeRange = { readonly startMs: number; readonly endMs: number }
type WorkWindow = TimeRange & { readonly label?: 'Morning' | 'Afternoon' | 'Full day' }

const minuteMs = 60_000
const quarterHourMs = 15 * minuteMs
const minimumMinutes: Record<Effort, number> = { day: 360, 'half-day': 180, 'multi-session': 120, small: 60 }
// @effect-diagnostics-next-line globalDate:off -- Use the host's local calendar and DST rules for work windows.
const localDate = (ms: number) => new Date(ms)

const localTime = (day: Date, hours: number, minutes: number) => {
  const time = localDate(day.getTime())
  return time.setHours(hours, minutes, 0, 0)
}

const overlaps = (a: TimeRange, b: TimeRange) => a.startMs < b.endMs && b.startMs < a.endMs

const workWindows = (day: Date, nowMs: number, busy: ReadonlyArray<TimeRange>): ReadonlyArray<WorkWindow> => {
  if (day.getDay() !== 0 && day.getDay() !== 6) {
    return [{ startMs: localTime(day, 17, 30), endMs: localTime(day, 21, 0) }]
  }
  const morning = { startMs: localTime(day, 8, 30), endMs: localTime(day, 12, 30) }
  const afternoon = { startMs: localTime(day, 13, 0), endMs: localTime(day, 17, 30) }
  const fullDay = { startMs: morning.startMs, endMs: afternoon.endMs }
  if (nowMs <= fullDay.startMs && !Arr.some(busy, (event) => overlaps(event, fullDay))) {
    return [{ ...fullDay, label: 'Full day' }]
  }
  return [
    { ...morning, label: 'Morning' },
    { ...afternoon, label: 'Afternoon' },
  ]
}

const openRanges = (window: TimeRange, earliestMs: number, busy: ReadonlyArray<TimeRange>) => {
  const ranges: Array<TimeRange> = []
  let startMs = Math.max(window.startMs, earliestMs)
  for (const event of busy) {
    if (event.startMs >= window.endMs) {
      break
    }
    if (event.endMs > startMs) {
      if (event.startMs - startMs >= minimumMinutes.small * minuteMs) {
        ranges.push({ startMs, endMs: event.startMs })
      }
      startMs = event.endMs
    }
  }
  if (window.endMs - startMs >= minimumMinutes.small * minuteMs) {
    ranges.push({ startMs, endMs: window.endMs })
  }
  return ranges
}

const clockTime = (ms: number) => {
  const date = localDate(ms)
  const hours = date.getHours()
  return {
    time: `${hours % 12 || 12}:${Str.padStart(2, '0')(String(date.getMinutes()))}`,
    period: hours < 12 ? 'AM' : 'PM',
  }
}

const dateLabel = (day: Date, offset: number) => {
  if (offset === 0) {
    return 'Today'
  }
  if (offset === 1) {
    return 'Tomorrow'
  }
  return day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

const timeLabel = (range: TimeRange, window: WorkWindow) => {
  if (window.label !== undefined && range.startMs === window.startMs && range.endMs === window.endMs) {
    return window.label
  }
  const start = clockTime(range.startMs)
  const end = clockTime(range.endMs)
  const startLabel = start.period === end.period ? start.time : `${start.time} ${start.period}`
  return `${startLabel}–${end.time} ${end.period}`
}

const durationLabel = (minutes: number) => {
  if (minutes >= minimumMinutes.day) {
    return 'Full day'
  }
  if (minutes >= minimumMinutes['half-day']) {
    return 'Half day'
  }
  return minutes >= minimumMinutes['multi-session'] ? '2–3 hrs' : '1–2 hrs'
}

export const computeCalendarPockets = ({
  nowMs,
  events,
  projects,
  horizonDays = 7,
  maxPockets = 6,
}: {
  readonly nowMs: number
  readonly events: ReadonlyArray<PlannerCalendarEvent>
  readonly projects: ReadonlyArray<PlannerProject>
  readonly horizonDays?: number
  readonly maxPockets?: number
}): ReadonlyArray<PlannerPocket> => {
  const now = localDate(nowMs)
  const limit = Math.trunc(maxPockets)
  if (!Number.isFinite(now.getTime()) || !Number.isFinite(horizonDays) || !(limit > 0)) {
    return []
  }
  const validEvents = Arr.filter(events, (event) => event.startMs < event.endMs)
  const allDayEvents = Arr.filter(validEvents, (event) => event.allDay)
  const busy = Arr.filter(validEvents, (event) => !event.allDay).sort((a, b) => a.startMs - b.startMs)
  const candidates = Arr.flatMap(projects, (project) => {
    const eligible = Arr.filter(
      project.pieces,
      (piece) => piece.status !== 'done' && piece.status !== 'held' && piece.schedule === undefined
    )
    return Arr.map(eligible, (piece) => ({ piece, project, minutes: minimumMinutes[piece.effort] }))
  }).sort((a, b) => b.minutes - a.minutes)

  const elapsedMs = (now.getMinutes() % 15) * minuteMs + now.getSeconds() * 1000 + now.getMilliseconds()
  const earliestMs = nowMs + ((quarterHourMs - elapsedMs) % quarterHourMs)
  const pockets: Array<PlannerPocket> = []
  const matchedIds: Array<string> = []
  for (let offset = 0; offset < Math.trunc(horizonDays); offset += 1) {
    const day = localDate(now.getTime())
    day.setDate(now.getDate() + offset)
    // All-day events use UTC midnight to encode a date, not a local instant.
    const dateAtUtcMidnight = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())
    if (Arr.some(allDayEvents, (event) => event.startMs <= dateAtUtcMidnight && dateAtUtcMidnight < event.endMs)) {
      continue
    }
    const dayLabel = dateLabel(day, offset)
    for (const window of workWindows(day, nowMs, busy)) {
      for (const range of openRanges(window, earliestMs, busy)) {
        const minutes = (range.endMs - range.startMs) / minuteMs
        const match = Arr.findFirst(
          candidates,
          (candidate) => candidate.minutes <= minutes && !matchedIds.includes(candidate.piece.id)
        ).pipe(Option.orElse(() => Arr.findFirst(candidates, (candidate) => candidate.minutes <= minutes)))
        if (Option.isSome(match)) {
          matchedIds.push(match.value.piece.id)
        }
        pockets.push({
          ...range,
          id: `calendar-${range.startMs}-${range.endMs}`,
          whenLabel: `${dayLabel} · ${timeLabel(range, window)}`,
          duration: durationLabel(minutes),
          source: 'calendar',
          ...Option.match(match, {
            onNone: () => ({ fit: 'Open pocket', note: 'Clear window · no calendar conflicts' }),
            onSome: ({ piece, project }) => ({
              fit: piece.title,
              matchedPieceId: piece.id,
              matchedProjectId: project.id,
              note: `${project.name} · fits ${effortLabel(piece.effort)}`,
            }),
          }),
        })
        if (pockets.length === limit) {
          return pockets
        }
      }
    }
  }
  return pockets
}
