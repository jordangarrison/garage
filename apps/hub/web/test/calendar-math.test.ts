import { assert, it } from '@effect/vitest'
import { CalendarEventWrite } from '@garage/calendar'
import type { CalendarEvent } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { describe } from 'vitest'

import {
  MILLIS_PER_DAY,
  addDaysIso,
  addMonthsIso,
  buildEventWrite,
  checklistWeekDates,
  dateRangeForView,
  draftFromEvent,
  eventsForDate,
  formatClock,
  formatDayLong,
  formatDayShort,
  formatTimeRange,
  formatWeekRangeTitle,
  groupUpcomingBoardDays,
  localDateTimeToEpochMs,
  mondayOfWeek,
  monthGridDays,
  nextDaysIso,
  startOfWeekIso,
  utcMidnightMs,
  weekDaysIso,
} from '../src/calendar-math.js'
import type { UpcomingBoardDaySegment } from '../src/calendar-math.js'

describe('calendar-math', () => {
  it('computes Sunday-start 7-day weeks and month grids', () => {
    assert.strictEqual(startOfWeekIso('2026-12-02'), '2026-11-29')
    assert.deepStrictEqual(weekDaysIso('2026-12-02'), [
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])

    const dec2026 = monthGridDays({ anchorDateIso: '2026-12-02', todayIso: '2026-12-02' })
    assert.strictEqual(Arr.length(dec2026), 35)
    assert.strictEqual(Option.getOrUndefined(Arr.head(dec2026))?.dateIso, '2026-11-29')
    assert.strictEqual(Option.getOrUndefined(Arr.last(dec2026))?.dateIso, '2027-01-02')

    // August 2026 starts on Saturday (index 6) and has 31 days -> 37 cells -> 42-cell grid
    const aug2026 = monthGridDays({ anchorDateIso: '2026-08-15', todayIso: '2026-08-15' })
    assert.strictEqual(Arr.length(aug2026), 42)
  })

  it('finds the Monday of a checklist week without changing Sunday-start calendars', () => {
    assert.strictEqual(mondayOfWeek('2027-01-03'), '2026-12-28')
    assert.strictEqual(mondayOfWeek('2027-01-04'), '2027-01-04')
    assert.strictEqual(mondayOfWeek('2027-01-05'), '2027-01-04')
    assert.strictEqual(startOfWeekIso('2027-01-05'), '2027-01-03')
  })

  it('lists Monday through Friday or Sunday across a year boundary', () => {
    assert.deepStrictEqual(checklistWeekDates('2026-12-28', 'weekdays'), [
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ])
    assert.deepStrictEqual(checklistWeekDates('2026-12-28', 'daily'), [
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ])
  })

  it('clamps end-of-month dates when stepping months', () => {
    assert.strictEqual(addMonthsIso({ dateIso: '2026-01-31', deltaMonths: 1 }), '2026-02-28')
    assert.strictEqual(addMonthsIso({ dateIso: '2024-01-31', deltaMonths: 1 }), '2024-02-29')
    assert.strictEqual(addDaysIso({ dateIso: '2026-12-31', deltaDays: 1 }), '2027-01-01')
  })

  it('sorts events for a date with all-day first, then chronological timed events', () => {
    const dayUtc = Option.getOrElse(utcMidnightMs('2026-12-02'), () => 0)
    const morningStart = Option.getOrElse(
      localDateTimeToEpochMs({ dateIso: '2026-12-02', timeHm: '08:30', offsetMinutes: -360 }),
      () => 0
    )
    const afternoonStart = Option.getOrElse(
      localDateTimeToEpochMs({ dateIso: '2026-12-02', timeHm: '15:00', offsetMinutes: -360 }),
      () => 0
    )

    const events: ReadonlyArray<CalendarEvent> = [
      {
        id: 'e-afternoon',
        sourceId: 'local',
        externalId: null,
        recurringEventId: null,
        title: 'Dentist',
        description: '',
        location: '',
        startAtMs: afternoonStart,
        endAtMs: afternoonStart + 3_600_000,
        allDay: false,
        memberIds: ['alex'],
      },
      {
        id: 'e-allday',
        sourceId: 'local',
        externalId: null,
        recurringEventId: null,
        title: 'School Holiday',
        description: '',
        location: '',
        startAtMs: dayUtc,
        endAtMs: dayUtc + MILLIS_PER_DAY,
        allDay: true,
        memberIds: [],
      },
      {
        id: 'e-morning',
        sourceId: 'local',
        externalId: null,
        recurringEventId: null,
        title: 'Morning Coffee',
        description: '',
        location: 'Kitchen',
        startAtMs: morningStart,
        endAtMs: morningStart + 1_800_000,
        allDay: false,
        memberIds: ['sam'],
      },
    ]

    const sorted = eventsForDate({ events, dateIso: '2026-12-02', offsetMinutes: -360 })
    assert.deepStrictEqual(
      Arr.map(sorted, (event) => event.id),
      ['e-allday', 'e-morning', 'e-afternoon']
    )
    const allDayEvent = Arr.get(events, 1)
    assert.isTrue(Option.isSome(allDayEvent))
    if (Option.isSome(allDayEvent)) {
      assert.strictEqual(formatTimeRange({ event: allDayEvent.value, offsetMinutes: -360 }), 'All day')
    }
    assert.strictEqual(formatClock({ epochMs: morningStart, offsetMinutes: -360 }), '8:30 AM')
  })

  it('formats the 24-hour clock with leading zeroes and local offsets', () => {
    assert.strictEqual(formatClock({ epochMs: 0, offsetMinutes: 5, clockFormat: '24h' }), '00:05')
    assert.strictEqual(formatClock({ epochMs: 0, offsetMinutes: -65, clockFormat: '24h' }), '22:55')
  })

  it('formats headings and computes view ranges', () => {
    assert.strictEqual(formatDayLong('2026-12-02'), 'Wednesday, December 2, 2026')
    assert.strictEqual(formatWeekRangeTitle('2026-12-02'), 'Nov 29 – Dec 5, 2026')

    const dayRange = dateRangeForView({ view: 'day', anchorDateIso: '2026-12-02' })
    const weekRange = dateRangeForView({ view: 'week', anchorDateIso: '2026-12-02' })
    const monthRange = dateRangeForView({ view: 'month', anchorDateIso: '2026-12-02' })

    assert.isTrue(dayRange.endAtMs - dayRange.startAtMs === 3 * MILLIS_PER_DAY)
    assert.isTrue(weekRange.endAtMs - weekRange.startAtMs === 9 * MILLIS_PER_DAY)
    assert.isTrue(monthRange.endAtMs - monthRange.startAtMs === 44 * MILLIS_PER_DAY)
  })

  it.effect('builds schema-valid all-day and timed CalendarEventWrite payloads and round-trips drafts', () =>
    Effect.gen(function* () {
      const allDayResult = buildEventWrite({
        draft: {
          title: '  Camping Trip  ',
          description: 'Bring firewood',
          location: 'State Park',
          startDateIso: '2026-12-05',
          startTimeHm: '09:00',
          endDateIso: '2026-12-06',
          endTimeHm: '10:00',
          allDay: true,
          memberIds: ['alex', 'alex', 'sam'],
        },
        offsetMinutes: -360,
      })

      assert.isTrue(allDayResult.ok)
      if (!allDayResult.ok) {
        return
      }

      const decodedAllDay = yield* Schema.decodeEffect(CalendarEventWrite)(allDayResult.value)
      assert.strictEqual(decodedAllDay.title, 'Camping Trip')
      assert.strictEqual(decodedAllDay.startAtMs % MILLIS_PER_DAY, 0)
      assert.strictEqual(decodedAllDay.endAtMs % MILLIS_PER_DAY, 0)
      assert.strictEqual(decodedAllDay.endAtMs - decodedAllDay.startAtMs, 2 * MILLIS_PER_DAY)
      assert.deepStrictEqual(decodedAllDay.memberIds, ['alex', 'sam'])

      const roundTripped = draftFromEvent({
        event: {
          id: 'ev-1',
          sourceId: 'local',
          externalId: null,
          recurringEventId: null,
          ...decodedAllDay,
        },
        offsetMinutes: -360,
      })
      assert.strictEqual(roundTripped.startDateIso, '2026-12-05')
      assert.strictEqual(roundTripped.endDateIso, '2026-12-06')

      const badEnd = buildEventWrite({
        draft: {
          title: 'Backwards',
          description: '',
          location: '',
          startDateIso: '2026-12-05',
          startTimeHm: '14:00',
          endDateIso: '2026-12-05',
          endTimeHm: '13:00',
          allDay: false,
          memberIds: [],
        },
        offsetMinutes: 0,
      })
      assert.isFalse(badEnd.ok)
    })
  )
})

const isWeekendLabel = (dateIso: string): boolean => {
  const weekday = formatDayShort(dateIso).weekday
  return weekday === 'Sat' || weekday === 'Sun'
}

const assertBalancedWindow = (startDateIso: string): ReadonlyArray<UpcomingBoardDaySegment> => {
  const dates = nextDaysIso({ startDateIso, count: 7 })
  const segments = groupUpcomingBoardDays(dates)
  assert.deepStrictEqual(
    Arr.flatMap(segments, (segment) => segment.dates),
    dates
  )
  Arr.forEach(segments, (segment) => {
    const count = Arr.length(segment.dates)
    assert.strictEqual(count > 0, true)
    assert.strictEqual(count > 1 && count % segment.columns === 1, false)
    assert.strictEqual(segment.columns <= count, true)
    Arr.forEach(segment.dates, (dateIso) => {
      assert.strictEqual(isWeekendLabel(dateIso), segment.kind === 'weekend')
    })
  })
  return segments
}

describe('groupUpcomingBoardDays', () => {
  it('splits a Thursday start into weekday, weekend, and weekday runs', () => {
    const segments = assertBalancedWindow('2026-12-03')
    assert.deepStrictEqual(
      Arr.map(segments, (segment) => ({ kind: segment.kind, dates: segment.dates, columns: segment.columns })),
      [
        { kind: 'weekday', dates: ['2026-12-03', '2026-12-04'], columns: 2 },
        { kind: 'weekend', dates: ['2026-12-05', '2026-12-06'], columns: 2 },
        { kind: 'weekday', dates: ['2026-12-07', '2026-12-08', '2026-12-09'], columns: 3 },
      ]
    )
  })

  it('keeps order and avoids orphan cards from Saturday, Sunday, and Monday starts', () => {
    const emptySegment: UpcomingBoardDaySegment = { kind: 'weekday', dates: [], columns: 0 }
    const saturday = assertBalancedWindow('2026-12-05')
    const saturdayFirst = Option.getOrElse(Arr.head(saturday), () => emptySegment)
    const saturdayLast = Option.getOrElse(Arr.last(saturday), () => emptySegment)
    assert.deepStrictEqual(
      Arr.map(saturday, (segment) => segment.kind),
      ['weekend', 'weekday']
    )
    assert.strictEqual(Arr.length(saturdayFirst.dates), 2)
    assert.strictEqual(saturdayFirst.columns, 2)
    assert.strictEqual(Arr.length(saturdayLast.dates), 5)
    assert.strictEqual(saturdayLast.columns, 3)

    const sunday = assertBalancedWindow('2026-12-06')
    assert.deepStrictEqual(
      Arr.map(sunday, (segment) => ({
        kind: segment.kind,
        columns: segment.columns,
        count: Arr.length(segment.dates),
      })),
      [
        { kind: 'weekend', columns: 1, count: 1 },
        { kind: 'weekday', columns: 3, count: 5 },
        { kind: 'weekend', columns: 1, count: 1 },
      ]
    )

    const monday = assertBalancedWindow('2026-12-07')
    assert.deepStrictEqual(
      Arr.map(monday, (segment) => ({
        kind: segment.kind,
        columns: segment.columns,
        count: Arr.length(segment.dates),
      })),
      [
        { kind: 'weekday', columns: 3, count: 5 },
        { kind: 'weekend', columns: 2, count: 2 },
      ]
    )
  })

  it('has zero orphans for every 7-day start in the week', () => {
    Arr.forEach(nextDaysIso({ startDateIso: '2026-12-03', count: 7 }), (startDateIso) => {
      assertBalancedWindow(startDateIso)
    })
    assert.deepStrictEqual(groupUpcomingBoardDays([]), [])
  })
})
