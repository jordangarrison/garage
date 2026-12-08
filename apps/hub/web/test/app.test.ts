import { Router } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { DayNote, localSourceId } from '@garage/calendar'
import type { CalendarEvent, CalendarSourceSummary } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Str from 'effect/String'

import { App } from '../src/App.js'
import { InkScratchpad, InkScratchpadMessage } from '../src/components/InkScratchpad.js'
import { BoardPage, BoardPageMessage } from '../src/pages/BoardPage.js'
import { AppRoute } from '../src/routes.js'
import { defaultHubSettings } from '../src/rpc.js'
import { AppServicesLayer } from '../src/services.js'
import { hubTestApi } from './rpc-fixture.js'

const dateIso = '2026-12-05'
const initialNowMs = 1_796_472_000_000
const apiLayer = hubTestApi(
  Effect.succeed({
    'calendar.getDayNote': () =>
      Effect.succeed({ dateIso, text: 'Example pinned note', strokes: [], updatedAtMs: initialNowMs }),
  })
)
const services = AppServicesLayer.pipe(Layer.provideMerge(apiLayer))

const renderRoute = (url: string, routeServices = services) => {
  const props = Router.currentRoute(AppRoute).pipe(Effect.map((route) => ({ route, offsetMinutes: 0, initialNowMs })))
  return HtmlServer.renderToHtml(App, props).pipe(
    Effect.provide([Router.static({ routes: AppRoute, url }), routeServices])
  )
}

it.effect('renders the home route and mounts the day ink scratchpad', () =>
  Effect.gen(function* () {
    const page = yield* renderRoute('/')
    assert.include(page.head, 'Home')
    assert.include(page.html, 'Today')
    assert.include(page.html, 'Example pinned note')
    assert.include(page.html, '<canvas')
  })
)

it.effect('offers native Planner navigation in the app shell but not on the Wall Board', () =>
  Effect.gen(function* () {
    const home = yield* renderRoute('/')
    const board = yield* renderRoute('/board')
    assert.include(home.html, 'aria-label="Switch Garage app"')
    assert.match(home.html, /<a[^>]+href="\/planner\/"[^>]+target="_top"[^>]*>Planner<\/a>/u)
    assert.notInclude(board.html, 'aria-label="Switch Garage app"')
  })
)

it.effect('follows week, month, and day routes and shows an ink scratchpad only in day view', () =>
  Effect.gen(function* () {
    const week = yield* renderRoute(`/calendar?date=${dateIso}`)
    const month = yield* renderRoute(`/calendar?view=month&date=${dateIso}`)
    const day = yield* renderRoute(`/calendar?view=day&date=${dateIso}`)
    assert.include(week.html, 'grid-cols-1 gap-3 md:grid-cols-7')
    assert.include(month.html, 'grid-cols-7 divide-x divide-y')
    assert.notInclude(week.html, '<canvas')
    assert.notInclude(month.html, '<canvas')
    assert.include(day.html, `Schedule for ${dateIso}`)
    assert.include(day.html, '<canvas')
    assert.include(day.html, 'aspect-ratio:720 / 320')
  })
)

it.effect('batches month notes across grid boundaries and refreshes the cell after a modal save', () =>
  Effect.gen(function* () {
    const spilloverDate = '2026-11-29'
    const original = DayNote.make({
      dateIso: spilloverDate,
      strokes: [[{ x: 0.1, y: 0.2 }]],
      strokeColors: ['#DB2777'],
      text: 'Original note',
      updatedAtMs: initialNowMs,
    })
    const saved = yield* Ref.make(original)
    const batchCalls = yield* Ref.make(0)
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listDayNotes': (range) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(range, { startDateIso: spilloverDate, endDateIso: '2027-01-02' })
            yield* Ref.update(batchCalls, (calls) => calls + 1)
            return [yield* Ref.get(saved)]
          }),
        'calendar.getDayNote': ({ dateIso }) =>
          Effect.gen(function* () {
            assert.strictEqual(dateIso, spilloverDate)
            return yield* Ref.get(saved)
          }),
        'calendar.upsertDayNote': ({ dateIso, note }) =>
          Effect.gen(function* () {
            assert.strictEqual(dateIso, spilloverDate)
            assert.deepStrictEqual(note.strokeColors, original.strokeColors)
            assert.deepStrictEqual(note.strokes, original.strokes)
            const updated = { ...original, ...note, dateIso }
            yield* Ref.set(saved, updated)
            return updated
          }),
      })
    )
    const url = `/calendar?view=month&date=${dateIso}`
    const runtime = yield* Layer.build(
      Layer.mergeAll(
        Router.memory({ routes: AppRoute, url }),
        TestHost.layer(),
        AppServicesLayer.pipe(Layer.provideMerge(api))
      )
    )
    const play = yield* Effect.gen(function* () {
      const route = yield* Router.currentRoute(AppRoute)
      return yield* HtmlPlay.make(App, { route, initialNowMs, offsetMinutes: 0 })
    }).pipe(Effect.provide(runtime))

    yield* play.expect(Locator.text('Original note', { exact: true })).toHaveCount(1)
    const preview = Locator.attr('aria-label', `Handwritten note for ${spilloverDate}`)
    yield* play.expect(preview).toHaveAttribute('width', '720')
    yield* play.expect(preview).toHaveAttribute('height', '320')
    const initialBatchCalls = yield* Ref.get(batchCalls)
    assert.strictEqual(initialBatchCalls, 1)
    const draw = HtmlLocator.role('button', { name: `Draw on ${spilloverDate}` })
    const dialog = HtmlLocator.role('dialog', { name: `Draw on Day: ${spilloverDate}` })
    yield* play.click(draw)
    yield* play.expect(dialog).toHaveCount(1)
    const blue = HtmlLocator.role('button', { name: 'Pen color: Blue' })
    yield* play.click(blue)
    yield* play.expect(blue).toHaveAttribute('aria-pressed', 'true')
    yield* play.type(HtmlLocator.label('Typed note'), 'Updated note')
    yield* play.click(HtmlLocator.role('button', { name: 'Save Note' }))
    yield* play.expect(Locator.text('Saved to hub', { exact: true })).toHaveCount(1)
    yield* play.fire(dialog, 'cancel')
    yield* play.expect(dialog).toBeAbsent()
    yield* play.expect(Locator.text('Updated note', { exact: true })).toHaveCount(1)
    const totalBatchCalls = yield* Ref.get(batchCalls)
    assert.strictEqual(totalBatchCalls, 2)
  })
)

it.effect('shows the settings setup hint before Google OAuth is configured', () =>
  Effect.gen(function* () {
    const page = yield* renderRoute('/settings')
    assert.include(page.html, 'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URL, and ENCRYPTION_KEY')
    assert.notInclude(page.html, 'Connect Google Calendar')
  })
)

it.effect('sends a new event to the selected active Google calendar', () =>
  Effect.gen(function* () {
    const google = {
      id: 'test-active',
      name: 'Shared calendar',
      provider: 'google' as const,
      isActive: true,
      lastSyncAt: null,
      ownerMemberId: null,
      colorToken: 'ochre',
    }
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listSources': () =>
          Effect.succeed([google, { ...google, id: 'test-paused', name: 'Paused calendar', isActive: false }]),
        'calendar.createEvent': (payload) =>
          Effect.sync(() => {
            assert.equal(payload.sourceId, google.id)
            return {
              ...payload,
              id: 'test-created',
              sourceId: google.id,
              externalId: 'test-remote-id',
              recurringEventId: null,
            }
          }),
      })
    )
    const context = yield* Layer.build(
      Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: '/' }),
        TestHost.layer(),
        AppServicesLayer.pipe(Layer.provideMerge(api))
      )
    )
    const play = yield* HtmlPlay.make(App, {
      route: AppRoute.Home(),
      initialNowMs,
      offsetMinutes: 0,
    }).pipe(Effect.provide(context))
    yield* play.click('+ Add Event')
    const calendar = HtmlLocator.role('combobox', { name: 'Calendar' })
    yield* play.expect(HtmlLocator.role('option', { name: 'Google · Shared calendar' })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('option', { name: 'Local · On this Hub' })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('option', { name: 'Paused calendar' })).toBeAbsent()
    yield* play.expect(Locator.text('Syncs to Google Calendar', { exact: true })).toHaveCount(1)
    yield* play.change(calendar, google.id)
    const title = HtmlLocator.label('Title', { exact: true })
    yield* play.type(title, 'Example event')
    yield* play.submit(title)
    yield* play.expect(HtmlLocator.role('dialog', { name: 'New event' })).toBeAbsent()
  })
)

const timedEvent = (sourceId: string): CalendarEvent => ({
  id: 'example-event',
  sourceId,
  externalId: null,
  recurringEventId: null,
  title: 'Example synced dinner',
  description: '',
  location: '',
  startAtMs: Date.UTC(2026, 11, 5, 15, 0),
  endAtMs: Date.UTC(2026, 11, 5, 16, 0),
  allDay: false,
  memberIds: [],
})

const calendarSource = (fields: Pick<CalendarSourceSummary, 'id' | 'name' | 'provider'>): CalendarSourceSummary => ({
  lastSyncAt: null,
  isActive: true,
  ownerMemberId: null,
  colorToken: 'blue',
  ...fields,
})

it.effect('labels each event with its calendar when more than one source is connected', () =>
  Effect.gen(function* () {
    const family = calendarSource({ id: 'family', name: 'Family Calendar', provider: 'google' })
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listEvents': () => Effect.succeed([timedEvent(family.id)]),
        'calendar.listSources': () =>
          Effect.succeed([calendarSource({ id: localSourceId, name: 'Local', provider: 'local' }), family]),
      })
    )
    const routeServices = AppServicesLayer.pipe(Layer.provideMerge(api))
    const day = yield* renderRoute(`/calendar?view=day&date=${dateIso}`, routeServices)
    const week = yield* renderRoute(`/calendar?date=${dateIso}`, routeServices)
    const month = yield* renderRoute(`/calendar?view=month&date=${dateIso}`, routeServices)
    assert.include(day.html, 'title="Google · Family Calendar"')
    assert.include(day.html, '>Family Calendar<')
    assert.notInclude(day.html, '>Google · Family Calendar<')
    assert.include(week.html, 'title="Google · Family Calendar"')
    assert.notInclude(week.html, '>Google · Family Calendar<')
    assert.include(month.html, 'title="Google · Family Calendar"')
  })
)

it.effect('shows source accents and every assigned member on Calendar, Home, and Wall Board', () =>
  Effect.gen(function* () {
    const local = { ...calendarSource({ id: localSourceId, name: 'Local', provider: 'local' }), colorToken: 'plum' }
    const shared = {
      ...calendarSource({ id: 'shared', name: 'Shared calendar', provider: 'google' }),
      colorToken: 'ochre',
    }
    const members = [
      { id: 'first-member', displayName: 'First Member', colorToken: 'blue' },
      { id: 'second-member', displayName: 'Second Member', colorToken: 'green' },
    ]
    const today = { ...timedEvent(shared.id), memberIds: ['first-member', 'second-member'] }
    const upcoming = {
      ...timedEvent(local.id),
      id: 'upcoming',
      title: 'Example upcoming event',
      startAtMs: Date.UTC(2026, 11, 6, 15),
      endAtMs: Date.UTC(2026, 11, 6, 16),
      memberIds: ['second-member'],
    }
    const api = (defaultEink: boolean) =>
      hubTestApi(
        Effect.succeed({
          'hub.bootstrap': () =>
            Effect.succeed({
              members,
              settings: { ...defaultHubSettings, defaultEink },
              demoMode: false,
              googleOAuthConfigured: false,
              feeds: [],
            }),
          'calendar.listEvents': () => Effect.succeed([today, upcoming]),
          'calendar.listSources': () => Effect.succeed([local, shared]),
        })
      )
    const routeServices = AppServicesLayer.pipe(Layer.provideMerge(api(false)))
    const views = [
      `/calendar?view=week&date=${dateIso}`,
      `/calendar?view=day&date=${dateIso}`,
      `/calendar?view=month&date=${dateIso}`,
      '/',
      '/board',
    ]
    yield* Effect.forEach(
      views,
      (url) =>
        Effect.gen(function* () {
          const { html } = yield* renderRoute(url, routeServices)
          assert.include(html, 'border-left-color:var(--hub-ochre-dot)', url)
          assert.include(html, 'title="First Member" aria-label="First Member"', url)
          assert.match(html, /aria-label="First Member"[^>]*>F<\/span>/u, url)
          assert.match(html, /aria-label="Second Member"[^>]*>S<\/span>/u, url)
          assert.include(html, 'color-mix(in srgb, var(--hub-blue-dot) 65%, black)', url)
          assert.include(html, 'color-mix(in srgb, var(--hub-green-dot) 65%, black)', url)
          if (url === '/' || url === '/board') {
            assert.include(html, 'Example upcoming event', url)
            const accent = url === '/' ? 'border-left-color' : 'background-color'
            assert.include(html, `${accent}:var(--hub-plum-dot)`, url)
            assert.lengthOf(
              Arr.fromIterable(Str.matchAll(/aria-label="Second Member"/gu)(html)),
              url === '/' ? 2 : 1,
              url
            )
          }
        }),
      { concurrency: 1, discard: true }
    )
    const eink = yield* renderRoute('/board', AppServicesLayer.pipe(Layer.provideMerge(api(true))))
    assert.include(eink.html, 'data-eink="true"')
    assert.match(
      eink.html,
      /aria-label="First Member"[^>]*background-color:#fff;border-color:#000;color:#000[^>]*>F<\/span>/u
    )
    assert.lengthOf(
      Arr.fromIterable(
        Str.matchAll(/aria-label="Second Member"[^>]*background-color:#fff;border-color:#000;color:#000/gu)(eink.html)
      ),
      1
    )
  })
)

it.effect('hides calendar tags when the Hub has only one source', () =>
  Effect.gen(function* () {
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listEvents': () => Effect.succeed([timedEvent(localSourceId)]),
        'calendar.listSources': () =>
          Effect.succeed([calendarSource({ id: localSourceId, name: 'Local', provider: 'local' })]),
      })
    )
    const day = yield* renderRoute(`/calendar?view=day&date=${dateIso}`, AppServicesLayer.pipe(Layer.provideMerge(api)))
    assert.include(day.html, 'Example synced dinner')
    assert.notInclude(day.html, 'Local · On this Hub')
    assert.notInclude(day.html, 'Google ·')
  })
)

it.effect('shows the calendar an existing event lives on before editing', () =>
  Effect.gen(function* () {
    const family = calendarSource({ id: 'family', name: 'Family Calendar', provider: 'google' })
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listEvents': () => Effect.succeed([timedEvent(family.id)]),
        'calendar.listSources': () =>
          Effect.succeed([calendarSource({ id: localSourceId, name: 'Local', provider: 'local' }), family]),
      })
    )
    const context = yield* Layer.build(
      Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: '/' }),
        TestHost.layer(),
        AppServicesLayer.pipe(Layer.provideMerge(api))
      )
    )
    const play = yield* HtmlPlay.make(App, {
      route: AppRoute.Home(),
      initialNowMs,
      offsetMinutes: 0,
    }).pipe(Effect.provide(context))
    yield* play.click(HtmlLocator.role('button', { name: /Example synced dinner/ }))
    yield* play.expect(HtmlLocator.role('dialog', { name: 'Edit event' })).toHaveCount(1)
    yield* play.expect(Locator.text('Google · Family Calendar (two-way sync)', { exact: true })).toHaveCount(1)
    yield* play.expect(Locator.text('Syncs to Google Calendar', { exact: true })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('combobox', { name: 'Calendar' })).toBeAbsent()
    yield* play
      .expect(HtmlLocator.role('checkbox', { name: 'Apply members to all occurrences in this series' }))
      .toBeAbsent()
  })
)

it.effect('defaults to a series member assignment and lets the user save only this occurrence', () =>
  Effect.gen(function* () {
    const seriesEvent = { ...timedEvent('test-source'), externalId: 'test-occurrence', recurringEventId: 'test-series' }
    const checkbox = HtmlLocator.role('checkbox', { name: 'Apply members to all occurrences in this series' })
    yield* Effect.forEach(
      [true, false],
      (applyToSeries) =>
        Effect.gen(function* () {
          const api = hubTestApi(
            Effect.succeed({
              'calendar.listEvents': () => Effect.succeed([seriesEvent]),
              'calendar.updateEvent': ({ id, event }) =>
                Effect.sync(() => {
                  assert.equal(id, seriesEvent.id)
                  assert.equal(event.applyMembersToSeries, applyToSeries)
                  return seriesEvent
                }),
            })
          )
          const context = yield* Layer.build(
            Layer.mergeAll(
              Router.memory({ routes: AppRoute, url: '/' }),
              TestHost.layer(),
              AppServicesLayer.pipe(Layer.provideMerge(api))
            )
          )
          const play = yield* HtmlPlay.make(App, {
            route: AppRoute.Home(),
            initialNowMs,
            offsetMinutes: 0,
          }).pipe(Effect.provide(context))
          yield* play.click(HtmlLocator.role('button', { name: /Example synced dinner/ }))
          yield* play.expect(checkbox).toBeChecked()
          if (!applyToSeries) {
            yield* play.change(checkbox, { checked: false })
            yield* play.expect(checkbox).toBeChecked(false)
          }
          yield* play.submit(HtmlLocator.label('Title', { exact: true }))
          yield* play.expect(HtmlLocator.role('dialog', { name: 'Edit event' })).toBeAbsent()
        }).pipe(Effect.scoped),
      { concurrency: 1, discard: true }
    )
  })
)

it.effect('renders the wall board with its E-Ink control and pinned note', () =>
  Effect.gen(function* () {
    const page = yield* renderRoute('/board')
    assert.include(page.head, 'Wall Board')
    assert.include(page.html, 'E-Ink Mode')
    assert.include(page.html, 'Example pinned note')
    assert.include(page.html, 'Weekend')
    assert.include(page.html, 'bg-weekend')
    assert.include(page.html, 'border-rule-strong')
    assert.include(page.html, 'lg:grid-cols-4')
    assert.include(page.html, 'Daily Reminders')
    assert.notInclude(page.html, 'overflow-y-auto')
    assert.include(page.html, 'lg:h-dvh')
    assert.include(page.html, 'lg:overflow-hidden')
    assert.include(page.html, 'lg:col-span-4')
    assert.include(page.html, 'lg:col-span-8')
    assert.notInclude(page.html, 'sm:grid-cols-2')
    assert.notInclude(page.html, 'xl:grid-cols-2')
    assert.notInclude(page.html, 'lg:text-5xl')
    assert.notInclude(page.html, 'lg:text-6xl')
    assert.include(page.html, 'flex-1 min-h-0')
  })
)

const makeBoardEvents = (day: number, count: number) =>
  Arr.makeBy(count, (index) => ({
    ...timedEvent(localSourceId),
    id: `${String(day)}-${String(index)}`,
    title: `Event ${String(day)}-${String(index + 1)}`,
    startAtMs: Date.UTC(2026, 11, day, 11 + index),
    endAtMs: Date.UTC(2026, 11, day, 12 + index),
  }))

const exact = (value: string) => Locator.text(value, { exact: true })

it.effect('caps the board preview and expands Today, an upcoming day, and the note in place', () =>
  Effect.gen(function* () {
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listEvents': () => Effect.succeed([...makeBoardEvents(5, 5), ...makeBoardEvents(6, 3)]),
        'calendar.getDayNote': () =>
          Effect.succeed({ dateIso, text: 'Example note', strokes: [], updatedAtMs: initialNowMs }),
      })
    )
    const play = yield* HtmlPlay.make(App, { route: AppRoute.Board(), initialNowMs, offsetMinutes: 0 }).pipe(
      Effect.provide([
        Router.memory({ routes: AppRoute, url: '/board' }),
        TestHost.layer(),
        AppServicesLayer.pipe(Layer.provideMerge(api)),
      ])
    )
    yield* play.expect(exact('Event 5-3')).toHaveCount(1)
    yield* play.expect(exact('Event 5-4')).toBeAbsent()
    yield* play.expect(exact('Event 6-2')).toHaveCount(1)
    yield* play.expect(exact('Event 6-3')).toBeAbsent()
    yield* play.click(HtmlLocator.role('button', { name: 'Expand Today, +2 more' }))
    yield* play.expect(HtmlLocator.role('dialog', { name: 'Today' })).toHaveCount(1)
    yield* play.expect(exact('Event 5-5')).toHaveCount(1)
    yield* play.click(HtmlLocator.role('button', { name: 'Close' }))
    yield* play.expect(exact('Event 5-5')).toBeAbsent()
    yield* play.click(HtmlLocator.role('button', { name: 'Expand Sunday, December 6, 2026, +1 more' }))
    yield* play.expect(exact('Event 6-3')).toHaveCount(1)
    yield* play.click(HtmlLocator.role('button', { name: 'Close' }))
    yield* play.click(HtmlLocator.role('button', { name: 'Expand Pinned Note' }))
    const note = HtmlLocator.role('dialog', { name: 'Pinned Note' })
    yield* play.expect(note).toHaveCount(1)
    yield* play.fire(note, 'cancel')
    yield* play.expect(note).toBeAbsent()
  })
)

it.effect('shows an upcoming day drawing on the wall board and in the expanded day', () =>
  Effect.gen(function* () {
    const upcomingIso = '2026-12-06'
    const note = DayNote.make({
      dateIso: upcomingIso,
      strokes: [
        [
          { x: 0.2, y: 0.3 },
          { x: 0.7, y: 0.6 },
        ],
      ],
      strokeColors: ['#DB2777'],
      text: 'Sunday drawing',
      updatedAtMs: initialNowMs,
    })
    const ranges = yield* Ref.make<Array<{ readonly startDateIso: string; readonly endDateIso: string }>>([])
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listDayNotes': (range) =>
          Effect.gen(function* () {
            yield* Ref.update(ranges, (current) => Arr.append(current, range))
            return [note]
          }),
        'calendar.getDayNote': ({ dateIso: requested }) => Effect.succeed(requested === upcomingIso ? note : null),
      })
    )
    const routeServices = AppServicesLayer.pipe(Layer.provideMerge(api))
    const page = yield* renderRoute('/board', routeServices)
    const sunday = 'aria-label="Expand Sunday, December 6, 2026"'
    const monday = 'aria-label="Expand Monday, December 7, 2026"'
    const tuesday = 'aria-label="Expand Tuesday, December 8, 2026"'
    const drawing = `aria-label="Handwritten note for ${upcomingIso}"`
    const indexIn = (needle: string) => Option.getOrElse(Str.indexOf(needle)(page.html), () => -1)
    const sundayAt = indexIn(sunday)
    const drawingAt = indexIn(drawing)
    const mondayAt = indexIn(monday)
    const tuesdayAt = indexIn(tuesday)
    const between = (start: number, end: number) => Str.slice(start, end)(page.html)
    assert.strictEqual(sundayAt >= 0 && drawingAt > sundayAt && mondayAt > drawingAt, true)
    assert.notInclude(between(mondayAt, tuesdayAt), '<canvas')
    assert.include(between(sundayAt, mondayAt), 'aspect-ratio:720 / 320')
    assert.include(between(sundayAt, mondayAt), 'width="720"')
    assert.include(between(sundayAt, mondayAt), 'height="320"')

    const play = yield* HtmlPlay.make(App, { route: AppRoute.Board(), initialNowMs, offsetMinutes: 0 }).pipe(
      Effect.provide([Router.memory({ routes: AppRoute, url: '/board' }), TestHost.layer(), routeServices])
    )
    const preview = Locator.attr('aria-label', `Handwritten note for ${upcomingIso}`)
    yield* play.expect(preview).toHaveCount(1)
    yield* play.expect(preview).toHaveAttribute('width', '720')
    yield* play.expect(preview).toHaveAttribute('height', '320')
    yield* play.click(HtmlLocator.role('button', { name: 'E-Ink Mode' }))
    yield* play.expect(Locator.attr('data-eink', 'true')).toHaveCount(1)
    yield* play.expect(preview).toHaveCount(1)
    yield* play.click(HtmlLocator.role('button', { name: 'Expand Sunday, December 6, 2026' }))
    yield* play.expect(HtmlLocator.role('dialog', { name: 'Sunday, December 6, 2026' })).toHaveCount(1)
    yield* play.expect(exact('Sunday drawing')).toHaveCount(1)
    yield* play.expect(preview).toHaveCount(2)

    const seen = yield* Ref.get(ranges)
    assert.strictEqual(Arr.length(seen) > 0, true)
    assert.deepStrictEqual(
      Arr.map(seen, (range) => range),
      Arr.makeBy(Arr.length(seen), () => ({ startDateIso: upcomingIso, endDateIso: '2026-12-12' }))
    )
  })
)

it.effect('uses the configured timezone for the household date, clock, and event times', () =>
  Effect.gen(function* () {
    const now = Date.UTC(2026, 11, 6, 2)
    const event = { ...timedEvent(localSourceId), startAtMs: now, endAtMs: now + 3_600_000 }
    const api = hubTestApi(
      Effect.succeed({
        'hub.bootstrap': () =>
          Effect.succeed({
            settings: { ...defaultHubSettings, timezone: 'America/Chicago', clockFormat: '24h' },
            members: [],
            demoMode: false,
            googleOAuthConfigured: false,
            feeds: [],
          }),
        'calendar.listEvents': () => Effect.succeed([event]),
      })
    )
    yield* Effect.forEach(
      ['/board', '/', '/calendar?view=day'],
      (url) =>
        Effect.gen(function* () {
          const route = yield* Router.currentRoute(AppRoute)
          const page = yield* HtmlServer.renderToHtml(App, { route, initialNowMs: now, offsetMinutes: 0 })
          assert.include(page.html, '20:00 – 21:00', url)
          assert.include(page.html, 'December 5, 2026', url)
          if (url === '/board') {
            assert.include(page.html, 'aria-label="Current time">20:00</div>')
          }
        }).pipe(
          Effect.provide([Router.static({ routes: AppRoute, url }), AppServicesLayer.pipe(Layer.provideMerge(api))])
        ),
      { concurrency: 1, discard: true }
    )
  })
)

it.effect('applies the stored title, 24-hour clock, E-Ink default, and visibility on the wall board', () =>
  Effect.gen(function* () {
    const configured = hubTestApi(
      Effect.succeed({
        'hub.bootstrap': () =>
          Effect.succeed({
            members: [],
            feeds: [],
            demoMode: false,
            googleOAuthConfigured: false,
            settings: {
              ...defaultHubSettings,
              hubTitle: 'Example Hub',
              clockFormat: '24h',
              defaultEink: true,
              showPinnedNote: false,
              showRemindersOnBoard: false,
            },
          }),
        'calendar.getDayNote': () => Effect.die(new Error('Hidden note should not load')),
        'checklists.list': () => Effect.die(new Error('Hidden reminders should not load')),
      })
    )
    const page = yield* renderRoute('/board', AppServicesLayer.pipe(Layer.provideMerge(configured)))
    assert.include(page.html, 'Example Hub')
    assert.include(page.html, 'data-eink="true"')
    assert.match(page.html, /aria-label="Current time">\d{2}:\d{2}<\/div>/u)
    assert.notInclude(page.html, 'Pinned Note')
    assert.notInclude(page.html, 'Pinned Reminders')
  })
)

it.effect('toggles the wall board into high-contrast mode', () =>
  Effect.gen(function* () {
    const board = yield* TestHost.mount(BoardPage, {
      offsetMinutes: 0,
      nowMs: initialNowMs,
      todayIso: dateIso,
      timezone: 'local',
      effectiveTheme: 'dark',
    })
    yield* TestHost.settle
    board.send(BoardPageMessage.ToggledHighContrast())
    yield* TestHost.settle
    assert.strictEqual(board.model()?.highContrast, true)
    assert.include(board.text(), 'E-Ink: On')
  }).pipe(Effect.provide([TestHost.layer(), services]))
)

it.effect('rejects palm input and lets the user undo or clear ink without losing text', () =>
  Effect.gen(function* () {
    const pad = yield* TestHost.mount(InkScratchpad, {
      dateIso,
      heading: 'Day note',
      compact: false,
      effectiveTheme: 'light',
    })
    yield* TestHost.settle
    pad.send(InkScratchpadMessage.ToggledPenOnly())
    pad.send(InkScratchpadMessage.PointerDown({ pointerType: 'touch', x: 500, y: 170 }))
    pad.send(InkScratchpadMessage.PointerUp({ pointerType: 'touch', x: 500, y: 170 }))
    yield* TestHost.settle
    assert.deepStrictEqual(pad.model()?.strokes, [])

    pad.send(InkScratchpadMessage.SelectedColor({ color: '#9333EA' }))
    pad.send(InkScratchpadMessage.PointerDown({ pointerType: 'pen', x: 0, y: 0 }))
    pad.send(InkScratchpadMessage.SelectedColor({ color: '#16A34A' }))
    pad.send(InkScratchpadMessage.PointerMove({ pointerType: 'touch', x: 500, y: 170 }))
    pad.send(InkScratchpadMessage.PointerUp({ pointerType: 'touch', x: 500, y: 170 }))
    pad.send(InkScratchpadMessage.PointerUp({ pointerType: 'pen', x: 720, y: 320 }))
    yield* TestHost.settle
    assert.deepStrictEqual(pad.model()?.strokes, [
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    ])

    assert.deepStrictEqual(pad.model()?.strokeColors, ['#9333EA'])
    pad.send(InkScratchpadMessage.ClickedUndo())
    yield* TestHost.settle
    assert.deepStrictEqual(pad.model()?.strokes, [])
    assert.deepStrictEqual(pad.model()?.strokeColors, [])
    pad.send(InkScratchpadMessage.PointerDown({ pointerType: 'pen', x: 0, y: 0 }))
    pad.send(InkScratchpadMessage.PointerUp({ pointerType: 'pen', x: 720, y: 320 }))
    yield* TestHost.settle
    pad.send(InkScratchpadMessage.ClickedClear())
    yield* TestHost.settle
    assert.deepStrictEqual(pad.model()?.strokes, [])
    assert.deepStrictEqual(pad.model()?.strokeColors, [])
    assert.strictEqual(pad.model()?.text, 'Example pinned note')
  }).pipe(Effect.provide([TestHost.layer(), services]))
)
