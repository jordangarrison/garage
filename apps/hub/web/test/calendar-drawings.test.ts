import { Router } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { DayNote, localSourceId } from '@garage/calendar'
import type { CalendarEvent } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'

import { App } from '../src/App.js'
import { AppRoute } from '../src/routes.js'
import { AppServicesLayer } from '../src/services.js'
import { hubTestApi } from './rpc-fixture.js'

const anchorDate = '2026-12-02'
const initialNowMs = 1_796_472_000_000
const weekDates = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']
const weekRange = { startDateIso: '2026-11-29', endDateIso: '2026-12-05' }
const inkDate = '2026-11-29'
const textDate = '2026-12-04'
const emptyDate = '2026-12-01'

const inkNote = DayNote.make({
  dateIso: inkDate,
  strokes: [
    [
      { x: 0.1, y: 0.2 },
      { x: 0.8, y: 0.7 },
    ],
  ],
  strokeColors: ['#DB2777'],
  text: 'Sunday sketch',
  updatedAtMs: initialNowMs,
})
const textNote = DayNote.make({
  dateIso: textDate,
  strokes: [],
  strokeColors: [],
  text: 'Pickup list',
  updatedAtMs: initialNowMs,
})
const dayNote = DayNote.make({
  dateIso: anchorDate,
  strokes: [[{ x: 0.2, y: 0.3 }]],
  strokeColors: ['#2563EB'],
  text: 'Market list',
  updatedAtMs: initialNowMs,
})
const weekNotes = [inkNote, textNote]
const planningEvent: CalendarEvent = {
  id: 'week-planning',
  sourceId: localSourceId,
  externalId: null,
  recurringEventId: null,
  title: 'Week planning',
  description: '',
  location: '',
  startAtMs: Date.UTC(2026, 11, 2, 15),
  endAtMs: Date.UTC(2026, 11, 2, 16),
  allDay: false,
  memberIds: [],
}

const noteFor = (dateIso: string) =>
  Arr.findFirst(Arr.append(weekNotes, dayNote), (note) => note.dateIso === dateIso).pipe(Option.getOrNull)

const playCalendar = (url: string, api: ReturnType<typeof hubTestApi>) =>
  Effect.gen(function* () {
    const route = yield* Router.currentRoute(AppRoute)
    return yield* HtmlPlay.make(App, { route, initialNowMs, offsetMinutes: 0 })
  }).pipe(
    Effect.provide([
      Router.memory({ routes: AppRoute, url }),
      TestHost.layer(),
      AppServicesLayer.pipe(Layer.provideMerge(api)),
    ])
  )

it.effect('shows week drawings, a draw button beside each add button, and opens the drawing modal', () =>
  Effect.gen(function* () {
    const ranges = yield* Ref.make<ReadonlyArray<typeof weekRange>>([])
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listEvents': () => Effect.succeed([planningEvent]),
        'calendar.listDayNotes': (range) =>
          Ref.update(ranges, (current) => Arr.append(current, range)).pipe(Effect.as(weekNotes)),
        'calendar.getDayNote': ({ dateIso }) => Effect.succeed(noteFor(dateIso)),
      })
    )
    const services = AppServicesLayer.pipe(Layer.provideMerge(api))
    const weekUrl = `/calendar?date=${anchorDate}`
    const page = yield* HtmlServer.renderToHtml(
      App,
      Router.currentRoute(AppRoute).pipe(Effect.map((route) => ({ route, initialNowMs, offsetMinutes: 0 })))
    ).pipe(Effect.provide([Router.static({ routes: AppRoute, url: weekUrl }), services]))

    assert.include(page.html, 'grid-cols-1 gap-3 md:grid-cols-7')
    assert.include(page.html, 'class="ink-scene"')
    assert.notInclude(page.html, 'ink-canvas')
    assert.include(page.html, 'aspect-ratio:720 / 320')
    assert.include(page.html, `Handwritten note for ${inkDate}`)
    assert.notInclude(page.html, `Handwritten note for ${textDate}`)
    assert.include(page.html, 'Sunday sketch')
    assert.include(page.html, 'Pickup list')
    assert.include(page.html, 'Week planning')
    assert.match(
      page.html,
      new RegExp(`aria-label="Draw on ${inkDate}"[\\s\\S]{0,800}aria-label="New event on ${inkDate}"`, 'u')
    )

    const play = yield* playCalendar(weekUrl, api)
    yield* Effect.forEach(
      weekDates,
      (dateIso) =>
        Effect.gen(function* () {
          yield* play.expect(HtmlLocator.role('button', { name: `Draw on ${dateIso}` })).toHaveCount(1)
          yield* play.expect(HtmlLocator.role('button', { name: `New event on ${dateIso}` })).toHaveCount(1)
        }),
      { concurrency: 1, discard: true }
    )
    const calls = yield* Ref.get(ranges)
    assert.isTrue(Arr.isReadonlyArrayNonEmpty(calls))
    assert.isTrue(
      Arr.every(
        calls,
        (range) => range.startDateIso === weekRange.startDateIso && range.endDateIso === weekRange.endDateIso
      )
    )

    const preview = Locator.attr('aria-label', `Handwritten note for ${inkDate}`)
    yield* play.expect(preview).toHaveAttribute('width', '720')
    yield* play.expect(preview).toHaveAttribute('height', '320')
    yield* play.expect(HtmlLocator.role('button', { name: `Open drawing for ${emptyDate}` })).toBeAbsent()
    yield* play.expect(Locator.text('Sunday sketch', { exact: true })).toHaveCount(1)
    yield* play.expect(Locator.text('Pickup list', { exact: true })).toHaveCount(1)

    const inkDialog = HtmlLocator.role('dialog', { name: `Draw on Day: ${inkDate}` })
    yield* play.click(HtmlLocator.role('button', { name: `Open drawing for ${inkDate}` }))
    yield* play.expect(inkDialog).toHaveCount(1)
    yield* play.expect(Locator.attr('aria-label', `Ink scratchpad for ${inkDate}`)).toHaveCount(1)
    yield* play.fire(inkDialog, 'cancel')
    yield* play.expect(inkDialog).toBeAbsent()

    const emptyDialog = HtmlLocator.role('dialog', { name: `Draw on Day: ${emptyDate}` })
    yield* play.click(HtmlLocator.role('button', { name: `Draw on ${emptyDate}` }))
    yield* play.expect(emptyDialog).toHaveCount(1)
  })
)

it.effect("shows the full day drawing and note beside that day's events", () =>
  Effect.gen(function* () {
    const requestedDates = yield* Ref.make<ReadonlyArray<string>>([])
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listEvents': () => Effect.succeed([planningEvent]),
        'calendar.listDayNotes': () => Effect.die(new Error('Day view loads one note, not a week batch')),
        'calendar.getDayNote': ({ dateIso }) =>
          Ref.update(requestedDates, (current) => Arr.append(current, dateIso)).pipe(Effect.as(noteFor(dateIso))),
      })
    )
    const services = AppServicesLayer.pipe(Layer.provideMerge(api))
    const dayUrl = `/calendar?view=day&date=${anchorDate}`
    const page = yield* HtmlServer.renderToHtml(
      App,
      Router.currentRoute(AppRoute).pipe(Effect.map((route) => ({ route, initialNowMs, offsetMinutes: 0 })))
    ).pipe(Effect.provide([Router.static({ routes: AppRoute, url: dayUrl }), services]))

    assert.include(page.html, `Schedule for ${anchorDate}`)
    assert.include(page.html, 'Week planning')
    assert.include(page.html, 'Day Ink Scratchpad')
    assert.include(page.html, `Ink scratchpad for ${anchorDate}`)
    assert.include(page.html, 'ink-canvas')
    assert.include(page.html, 'aspect-ratio:720 / 320')
    assert.include(page.html, '1 stroke')
    assert.include(page.html, 'Market list')
    assert.include(page.html, `Draw on ${anchorDate}`)
    assert.include(page.html, 'lg:col-span-7')
    assert.include(page.html, 'lg:col-span-5')

    const play = yield* playCalendar(dayUrl, api)
    yield* play.expect(Locator.text('Week planning', { exact: true })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('heading', { name: 'Day Ink Scratchpad' })).toHaveCount(1)
    yield* play.expect(Locator.attr('aria-label', `Ink scratchpad for ${anchorDate}`)).toHaveCount(1)
    yield* play.expect(HtmlLocator.label('Typed note')).toHaveValue('Market list')
    const requested = yield* Ref.get(requestedDates)
    assert.isTrue(Arr.isReadonlyArrayNonEmpty(requested))
    assert.isTrue(Arr.every(requested, (dateIso) => dateIso === anchorDate))

    const dialog = HtmlLocator.role('dialog', { name: `Draw on Day: ${anchorDate}` })
    yield* play.click(HtmlLocator.role('button', { name: `Draw on ${anchorDate}` }))
    yield* play.expect(dialog).toHaveCount(1)
    yield* play.expect(HtmlLocator.label('Typed note')).toHaveCount(2)
  })
)
