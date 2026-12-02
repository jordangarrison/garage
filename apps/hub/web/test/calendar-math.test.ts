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
  dateRangeForView,
  draftFromEvent,
  eventsForDate,
  formatClock12h,
  formatDayLong,
  formatTimeRange,
  formatWeekRangeTitle,
  localDateTimeToEpochMs,
  monthGridDays,
  startOfWeekIso,
  utcMidnightMs,
  weekDaysIso,
} from '../src/calendar-math.js'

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
    assert.strictEqual(formatClock12h({ epochMs: morningStart, offsetMinutes: -360 }), '8:30 AM')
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
