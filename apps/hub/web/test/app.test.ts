import { Router } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { localSourceId } from '@garage/calendar'
import type { CalendarEvent, CalendarSourceSummary } from '@garage/calendar'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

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
  const props = Router.currentRoute(AppRoute).pipe(
    Effect.map((route) => ({ route, todayIso: dateIso, offsetMinutes: 0, initialNowMs }))
  )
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
    }
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listSources': () =>
          Effect.succeed([google, { ...google, id: 'test-paused', name: 'Paused calendar', isActive: false }]),
        'calendar.createEvent': (payload) =>
          Effect.sync(() => {
            assert.equal(payload.sourceId, google.id)
            return { ...payload, id: 'test-created', sourceId: google.id, externalId: 'test-remote-id' }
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
      todayIso: dateIso,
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
    assert.include(day.html, 'Google · Family Calendar')
    assert.include(week.html, 'Google · Family Calendar')
    assert.include(month.html, 'title="Google · Family Calendar"')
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
      todayIso: dateIso,
      initialNowMs,
      offsetMinutes: 0,
    }).pipe(Effect.provide(context))
    yield* play.click(HtmlLocator.role('button', { name: /Example synced dinner/ }))
    yield* play.expect(HtmlLocator.role('dialog', { name: 'Edit event' })).toHaveCount(1)
    yield* play.expect(Locator.text('Google · Family Calendar (two-way sync)', { exact: true })).toHaveCount(1)
    yield* play.expect(Locator.text('Syncs to Google Calendar', { exact: true })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('combobox', { name: 'Calendar' })).toBeAbsent()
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
    // 2026-12-05 is Saturday. The next 7 days are a 1-day weekend, a 5-day weekday run, and a 1-day weekend.
    assert.include(page.html, 'sm:grid-cols-3')
    assert.include(page.html, 'lg:h-dvh')
    assert.include(page.html, 'lg:overflow-hidden')
    assert.include(page.html, 'lg:col-span-4')
    assert.include(page.html, 'lg:col-span-8')
    assert.notInclude(page.html, 'sm:grid-cols-2')
    assert.notInclude(page.html, 'xl:grid-cols-2')
    assert.notInclude(page.html, 'lg:text-5xl')
    assert.notInclude(page.html, 'lg:text-6xl')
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
    const board = yield* TestHost.mount(BoardPage, { offsetMinutes: 0, initialNowMs, effectiveTheme: 'dark' })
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

    pad.send(InkScratchpadMessage.PointerDown({ pointerType: 'pen', x: 0, y: 0 }))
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

    pad.send(InkScratchpadMessage.ClickedUndo())
    yield* TestHost.settle
    assert.deepStrictEqual(pad.model()?.strokes, [])
    pad.send(InkScratchpadMessage.PointerDown({ pointerType: 'pen', x: 0, y: 0 }))
    pad.send(InkScratchpadMessage.PointerUp({ pointerType: 'pen', x: 720, y: 320 }))
    yield* TestHost.settle
    pad.send(InkScratchpadMessage.ClickedClear())
    yield* TestHost.settle
    assert.deepStrictEqual(pad.model()?.strokes, [])
    assert.strictEqual(pad.model()?.text, 'Example pinned note')
  }).pipe(Effect.provide([TestHost.layer(), services]))
)
