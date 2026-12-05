import type { CalendarEvent, CalendarEventWrite, EventRange } from '@garage/calendar'
import type { ChecklistSchedule } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as DateTime from 'effect/DateTime'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Str from 'effect/String'

import type { CalendarViewMode } from './routes.js'
import type { HubSettings } from './rpc.js'

export const MILLIS_PER_MINUTE = 60_000
export const MILLIS_PER_HOUR = 3_600_000
export const MILLIS_PER_DAY = 86_400_000

const WEEKDAY_SHORT: ReadonlyArray<string> = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAY_LONG: ReadonlyArray<string> = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]
const MONTH_SHORT: ReadonlyArray<string> = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
const MONTH_LONG: ReadonlyArray<string> = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export interface CalendarGridCell {
  readonly dateIso: string
  readonly dayOfMonth: number
  readonly inCurrentMonth: boolean
  readonly isToday: boolean
}

export interface EventFormDraft {
  readonly title: string
  readonly description: string
  readonly location: string
  readonly startDateIso: string
  readonly startTimeHm: string
  readonly endDateIso: string
  readonly endTimeHm: string
  readonly allDay: boolean
  readonly memberIds: ReadonlyArray<string>
}

export type EventWriteValidation =
  | { readonly ok: true; readonly value: CalendarEventWrite }
  | { readonly ok: false; readonly error: string }

const pad2 = (value: number): string => (value < 10 ? `0${String(value)}` : String(value))

const atIndex = <A>(items: ReadonlyArray<A>, index: number, fallback: A): A =>
  Option.getOrElse(Arr.get(items, index), () => fallback)

export const parseDateIso = (dateIso: string): Option.Option<DateTime.Utc> =>
  DateTime.make(dateIso).pipe(
    Option.filter((dt) => DateTime.formatIsoDateUtc(dt) === dateIso),
    Option.map(DateTime.removeTime)
  )

export const utcMidnightMs = (dateIso: string): Option.Option<number> =>
  parseDateIso(dateIso).pipe(Option.map(DateTime.toEpochMillis))

export const dateIsoFromEpochMs = (input: { readonly epochMs: number; readonly offsetMinutes?: number }): string => {
  const offsetMinutes = input.offsetMinutes ?? 0
  return DateTime.make(input.epochMs + offsetMinutes * MILLIS_PER_MINUTE).pipe(
    Option.map(DateTime.formatIsoDateUtc),
    Option.getOrElse(() => '1970-01-01')
  )
}

interface TimezoneInstant {
  readonly timezone: string
  readonly epochMs: number
  readonly fallbackOffsetMinutes: number
}

export const offsetMinutesForTimezone = ({ timezone, epochMs, fallbackOffsetMinutes }: TimezoneInstant): number => {
  if (timezone === 'local') {
    return fallbackOffsetMinutes
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' }).formatToParts(
      epochMs
    )
    const zone = Option.getOrUndefined(Arr.findFirst(parts, (part) => part.type === 'timeZoneName'))?.value
    if (zone === 'GMT') {
      return 0
    }
    const match = /^GMT([+-])(\d{2}):(\d{2})$/u.exec(zone ?? '')
    return match === null
      ? fallbackOffsetMinutes
      : (match[1] === '-' ? -1 : 1) * (60 * Number(match[2]) + Number(match[3]))
  } catch {
    return fallbackOffsetMinutes
  }
}

export const isoDateForTimezone = (input: TimezoneInstant): string =>
  dateIsoFromEpochMs({ epochMs: input.epochMs, offsetMinutes: offsetMinutesForTimezone(input) })

interface TimezoneOptions {
  readonly timezone?: string
  readonly offsetMinutes?: number
}

const offsetAt = (input: TimezoneOptions, epochMs: number): number =>
  offsetMinutesForTimezone({
    timezone: input.timezone ?? 'local',
    epochMs,
    fallbackOffsetMinutes: input.offsetMinutes ?? 0,
  })

const wallTimeToEpochMs = (input: TimezoneOptions, wallMs: number): number => {
  // Compare the offsets on both sides of a possible DST change. Use the first
  // instant in a repeated hour and move a skipped time forward by the gap.
  const before = wallMs - offsetAt(input, wallMs - MILLIS_PER_DAY) * MILLIS_PER_MINUTE
  const after = wallMs - offsetAt(input, wallMs + MILLIS_PER_DAY) * MILLIS_PER_MINUTE
  return before + offsetAt(input, before) * MILLIS_PER_MINUTE === wallMs
    ? before
    : after + offsetAt(input, after) * MILLIS_PER_MINUTE === wallMs
      ? after
      : Math.max(before, after)
}

export const localOffsetMinutes = (utc: DateTime.Utc): number => {
  const zoned = DateTime.setZone(utc, DateTime.zoneMakeLocal())
  return Math.round(DateTime.zonedOffset(zoned) / MILLIS_PER_MINUTE)
}

export const addDaysIso = (input: { readonly dateIso: string; readonly deltaDays: number }): string =>
  parseDateIso(input.dateIso).pipe(
    Option.map((dt) => DateTime.formatIsoDateUtc(DateTime.add(dt, { days: input.deltaDays }))),
    Option.getOrElse(() => input.dateIso)
  )

export const addMonthsIso = (input: { readonly dateIso: string; readonly deltaMonths: number }): string =>
  parseDateIso(input.dateIso).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      const totalMonths = parts.year * 12 + (parts.month - 1) + input.deltaMonths
      const targetYear = Math.floor(totalMonths / 12)
      const targetMonth = totalMonths - targetYear * 12 + 1
      const firstOfMonth = DateTime.make(`${String(targetYear)}-${pad2(targetMonth)}-01`)
      return Option.match(firstOfMonth, {
        onNone: () => input.dateIso,
        onSome: (first) => {
          const nextMonthFirst = DateTime.add(first, { months: 1 })
          const lastDay = DateTime.toPartsUtc(DateTime.subtract(nextMonthFirst, { days: 1 })).day
          const clampedDay = Math.min(parts.day, lastDay)
          return `${String(targetYear)}-${pad2(targetMonth)}-${pad2(clampedDay)}`
        },
      })
    }),
    Option.getOrElse(() => input.dateIso)
  )

export const weekdayIndexIso = (dateIso: string): number =>
  parseDateIso(dateIso).pipe(
    Option.map((dt) => DateTime.toPartsUtc(dt).weekDay),
    Option.getOrElse(() => 0)
  )

export const startOfWeekIso = (dateIso: string): string => addDaysIso({ dateIso, deltaDays: -weekdayIndexIso(dateIso) })

export const weekDaysIso = (anchorDateIso: string): ReadonlyArray<string> => {
  const start = startOfWeekIso(anchorDateIso)
  return Arr.makeBy(7, (index) => addDaysIso({ dateIso: start, deltaDays: index }))
}

export const nextDaysIso = (input: { readonly startDateIso: string; readonly count: number }): ReadonlyArray<string> =>
  input.count > 0
    ? Arr.makeBy(input.count, (index) => addDaysIso({ dateIso: input.startDateIso, deltaDays: index }))
    : []

export const mondayOfWeek = (dateIso: string): string =>
  addDaysIso({ dateIso, deltaDays: -((weekdayIndexIso(dateIso) + 6) % 7) })

// @effect-diagnostics-next-line missingPipeableSignature:off -- Both arguments describe one checklist week.
export const checklistWeekDates = (weekStartIso: string, schedule: ChecklistSchedule): ReadonlyArray<string> =>
  nextDaysIso({ startDateIso: weekStartIso, count: schedule === 'weekdays' ? 5 : 7 })

export const monthGridDays = (input: {
  readonly anchorDateIso: string
  readonly todayIso: string
}): ReadonlyArray<CalendarGridCell> =>
  parseDateIso(input.anchorDateIso).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      const firstIso = `${String(parts.year)}-${pad2(parts.month)}-01`
      const gridStart = startOfWeekIso(firstIso)
      const firstWeekDay = weekdayIndexIso(firstIso)
      const nextMonth = DateTime.add(DateTime.makeUnsafe(firstIso), { months: 1 })
      const daysInMonth = DateTime.toPartsUtc(DateTime.subtract(nextMonth, { days: 1 })).day
      const totalCells = firstWeekDay + daysInMonth > 35 ? 42 : 35

      return Arr.makeBy(totalCells, (index) => {
        const cellIso = addDaysIso({ dateIso: gridStart, deltaDays: index })
        const cellParts = parseDateIso(cellIso).pipe(
          Option.map(DateTime.toPartsUtc),
          Option.getOrElse(() => parts)
        )
        return {
          dateIso: cellIso,
          dayOfMonth: cellParts.day,
          inCurrentMonth: cellParts.month === parts.month && cellParts.year === parts.year,
          isToday: cellIso === input.todayIso,
        }
      })
    }),
    Option.getOrElse(() => [])
  )

export const dateRangeForView = (input: {
  readonly view: CalendarViewMode
  readonly anchorDateIso: string
}): EventRange => {
  const fallbackStart = 0
  if (input.view === 'day') {
    const startMs = Option.getOrElse(
      utcMidnightMs(addDaysIso({ dateIso: input.anchorDateIso, deltaDays: -1 })),
      () => fallbackStart
    )
    return { startAtMs: startMs, endAtMs: startMs + 3 * MILLIS_PER_DAY }
  }
  if (input.view === 'week') {
    const startIso = addDaysIso({ dateIso: startOfWeekIso(input.anchorDateIso), deltaDays: -1 })
    const startMs = Option.getOrElse(utcMidnightMs(startIso), () => fallbackStart)
    return { startAtMs: startMs, endAtMs: startMs + 9 * MILLIS_PER_DAY }
  }
  const monthStart = parseDateIso(input.anchorDateIso).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      return `${String(parts.year)}-${pad2(parts.month)}-01`
    }),
    Option.getOrElse(() => input.anchorDateIso)
  )
  const gridStart = addDaysIso({ dateIso: startOfWeekIso(monthStart), deltaDays: -1 })
  const startMs = Option.getOrElse(utcMidnightMs(gridStart), () => fallbackStart)
  return { startAtMs: startMs, endAtMs: startMs + 44 * MILLIS_PER_DAY }
}

const parseTimeHm = (timeHm: string): Option.Option<{ readonly hours: number; readonly minutes: number }> => {
  const parts = Str.split(':')(Str.trim(timeHm))
  const hoursRaw = Arr.get(parts, 0)
  const minutesRaw = Arr.get(parts, 1)
  if (Option.isNone(hoursRaw) || Option.isNone(minutesRaw) || Arr.length(parts) !== 2) {
    return Option.none()
  }
  const hours = Number(hoursRaw.value)
  const minutes = Number(minutesRaw.value)
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return Option.none()
  }
  return Option.some({ hours, minutes })
}

export const localDateTimeToEpochMs = (
  input: TimezoneOptions & {
    readonly dateIso: string
    readonly timeHm: string
  }
): Option.Option<number> =>
  Option.gen(function* () {
    const dayStartUtc = yield* utcMidnightMs(input.dateIso)
    const time = yield* parseTimeHm(input.timeHm)
    return wallTimeToEpochMs(input, dayStartUtc + time.hours * MILLIS_PER_HOUR + time.minutes * MILLIS_PER_MINUTE)
  })

export const epochMsToLocalTimeHm = (input: { readonly epochMs: number; readonly offsetMinutes: number }): string =>
  DateTime.make(input.epochMs + input.offsetMinutes * MILLIS_PER_MINUTE).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      return `${pad2(parts.hour)}:${pad2(parts.minute)}`
    }),
    Option.getOrElse(() => '09:00')
  )

const eventOrder: Order.Order<CalendarEvent> = Order.make((a, b) => {
  if (a.allDay !== b.allDay) {
    return a.allDay ? -1 : 1
  }
  if (a.startAtMs !== b.startAtMs) {
    return a.startAtMs < b.startAtMs ? -1 : 1
  }
  if (a.title === b.title) {
    return 0
  }
  return a.title < b.title ? -1 : 1
})

export const eventsForDate = (
  input: TimezoneOptions & {
    readonly events: ReadonlyArray<CalendarEvent>
    readonly dateIso: string
  }
): ReadonlyArray<CalendarEvent> =>
  Option.match(utcMidnightMs(input.dateIso), {
    onNone: () => [],
    onSome: (dayUtcStart) => {
      const dayUtcEnd = dayUtcStart + MILLIS_PER_DAY
      const localDayStart = wallTimeToEpochMs(input, dayUtcStart)
      const localDayEnd = wallTimeToEpochMs(input, dayUtcEnd)
      const matching = Arr.filter(input.events, (event) =>
        event.allDay
          ? event.startAtMs < dayUtcEnd && event.endAtMs > dayUtcStart
          : event.startAtMs < localDayEnd && event.endAtMs > localDayStart
      )
      return Arr.sort(matching, eventOrder)
    },
  })

export const formatClock = (input: {
  readonly epochMs: number
  readonly offsetMinutes: number
  readonly clockFormat?: HubSettings['clockFormat']
}): string =>
  DateTime.make(input.epochMs + input.offsetMinutes * MILLIS_PER_MINUTE).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      if (input.clockFormat === '24h') {
        return `${pad2(parts.hour)}:${pad2(parts.minute)}`
      }
      const meridiem = parts.hour >= 12 ? 'PM' : 'AM'
      const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12
      return `${String(hour12)}:${pad2(parts.minute)} ${meridiem}`
    }),
    Option.getOrElse(() => '--:--')
  )

export const formatTimeRange = (
  input: TimezoneOptions & {
    readonly event: CalendarEvent
    readonly clockFormat?: HubSettings['clockFormat']
  }
): string => {
  if (input.event.allDay) {
    return 'All day'
  }
  const clockFormat = input.clockFormat ?? '12h'
  const format = (epochMs: number) => formatClock({ epochMs, offsetMinutes: offsetAt(input, epochMs), clockFormat })
  return `${format(input.event.startAtMs)} – ${format(input.event.endAtMs)}`
}

export const formatDayLong = (dateIso: string): string =>
  parseDateIso(dateIso).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      const weekday = atIndex(WEEKDAY_LONG, parts.weekDay, 'Day')
      const month = atIndex(MONTH_LONG, parts.month - 1, 'Month')
      return `${weekday}, ${month} ${String(parts.day)}, ${String(parts.year)}`
    }),
    Option.getOrElse(() => dateIso)
  )

export const formatDayShort = (
  dateIso: string
): { readonly weekday: string; readonly day: string; readonly month: string } =>
  parseDateIso(dateIso).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      return {
        weekday: atIndex(WEEKDAY_SHORT, parts.weekDay, ''),
        day: String(parts.day),
        month: atIndex(MONTH_SHORT, parts.month - 1, ''),
      }
    }),
    Option.getOrElse(() => ({ weekday: '', day: dateIso, month: '' }))
  )

export const formatMonthYear = (dateIso: string): string =>
  parseDateIso(dateIso).pipe(
    Option.map((dt) => {
      const parts = DateTime.toPartsUtc(dt)
      return `${atIndex(MONTH_LONG, parts.month - 1, '')} ${String(parts.year)}`
    }),
    Option.getOrElse(() => dateIso)
  )

export const formatWeekRangeTitle = (anchorDateIso: string): string => {
  const days = weekDaysIso(anchorDateIso)
  const first = Option.getOrElse(Arr.head(days), () => anchorDateIso)
  const last = Option.getOrElse(Arr.last(days), () => anchorDateIso)
  const firstParts = formatDayShort(first)
  const lastParts = formatDayShort(last)
  const year = parseDateIso(last).pipe(
    Option.map((dt) => String(DateTime.toPartsUtc(dt).year)),
    Option.getOrElse(() => '')
  )
  return firstParts.month === lastParts.month
    ? `${firstParts.month} ${firstParts.day}–${lastParts.day}, ${year}`
    : `${firstParts.month} ${firstParts.day} – ${lastParts.month} ${lastParts.day}, ${year}`
}

export const buildEventWrite = (
  input: TimezoneOptions & {
    readonly draft: EventFormDraft
  }
): EventWriteValidation => {
  const draft = input.draft
  const title = Str.trim(draft.title)
  if (Str.isEmpty(title)) {
    return { ok: false, error: 'Enter a title for this event.' }
  }

  const uniqueMemberIds = Arr.dedupe(Arr.filter(draft.memberIds, Str.isNonEmpty))

  if (draft.allDay) {
    const startMsOpt = utcMidnightMs(draft.startDateIso)
    const endDayOpt = utcMidnightMs(draft.endDateIso)
    if (Option.isNone(startMsOpt) || Option.isNone(endDayOpt)) {
      return { ok: false, error: 'Choose valid start and end dates.' }
    }
    const startAtMs = startMsOpt.value
    const endAtMs = endDayOpt.value + MILLIS_PER_DAY
    if (endAtMs <= startAtMs) {
      return { ok: false, error: 'End date must be on or after the start date.' }
    }
    return {
      ok: true,
      value: {
        title,
        description: Str.trim(draft.description),
        location: Str.trim(draft.location),
        startAtMs,
        endAtMs,
        allDay: true,
        memberIds: uniqueMemberIds,
      },
    }
  }

  const startMsOpt = localDateTimeToEpochMs({
    ...input,
    dateIso: draft.startDateIso,
    timeHm: draft.startTimeHm,
  })
  const endMsOpt = localDateTimeToEpochMs({
    ...input,
    dateIso: draft.endDateIso,
    timeHm: draft.endTimeHm,
  })
  if (Option.isNone(startMsOpt) || Option.isNone(endMsOpt)) {
    return { ok: false, error: 'Choose valid start and end dates and times.' }
  }
  if (endMsOpt.value <= startMsOpt.value) {
    return { ok: false, error: 'End time must be after the start time.' }
  }

  return {
    ok: true,
    value: {
      title,
      description: Str.trim(draft.description),
      location: Str.trim(draft.location),
      startAtMs: startMsOpt.value,
      endAtMs: endMsOpt.value,
      allDay: false,
      memberIds: uniqueMemberIds,
    },
  }
}

export const defaultEventDraft = (input: {
  readonly dateIso: string
  readonly memberIds: ReadonlyArray<string>
}): EventFormDraft => ({
  title: '',
  description: '',
  location: '',
  startDateIso: input.dateIso,
  startTimeHm: '09:00',
  endDateIso: input.dateIso,
  endTimeHm: '10:00',
  allDay: false,
  memberIds: input.memberIds,
})

export const draftFromEvent = (
  input: TimezoneOptions & {
    readonly event: CalendarEvent
  }
): EventFormDraft => {
  const event = input.event
  if (event.allDay) {
    const startDateIso = dateIsoFromEpochMs({ epochMs: event.startAtMs, offsetMinutes: 0 })
    const inclusiveEndIso = addDaysIso({
      dateIso: dateIsoFromEpochMs({ epochMs: event.endAtMs, offsetMinutes: 0 }),
      deltaDays: -1,
    })
    return {
      title: event.title,
      description: event.description,
      location: event.location,
      startDateIso,
      startTimeHm: '09:00',
      endDateIso: inclusiveEndIso < startDateIso ? startDateIso : inclusiveEndIso,
      endTimeHm: '10:00',
      allDay: true,
      memberIds: event.memberIds,
    }
  }
  return {
    title: event.title,
    description: event.description,
    location: event.location,
    startDateIso: dateIsoFromEpochMs({ epochMs: event.startAtMs, offsetMinutes: offsetAt(input, event.startAtMs) }),
    startTimeHm: epochMsToLocalTimeHm({ epochMs: event.startAtMs, offsetMinutes: offsetAt(input, event.startAtMs) }),
    endDateIso: dateIsoFromEpochMs({ epochMs: event.endAtMs, offsetMinutes: offsetAt(input, event.endAtMs) }),
    endTimeHm: epochMsToLocalTimeHm({ epochMs: event.endAtMs, offsetMinutes: offsetAt(input, event.endAtMs) }),
    allDay: false,
    memberIds: event.memberIds,
  }
}
