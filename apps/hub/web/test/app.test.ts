import { Router } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'

import { HubApi } from '../src/api.js'
import { App } from '../src/App.js'
import { InkScratchpad, InkScratchpadMessage } from '../src/components/InkScratchpad.js'
import { BoardPage, BoardPageMessage } from '../src/pages/BoardPage.js'
import { AppRoute } from '../src/routes.js'
import { AppServicesLayer } from '../src/services.js'

const dateIso = '2026-12-05'
const initialNowMs = 1_796_472_000_000
const fakeHttp = HttpClient.make((request, url) =>
  Effect.sync(() => {
    const response = Match.value(url.pathname).pipe(
      Match.when('/api/hub/bootstrap', () => Response.json({ members: [], demoMode: false, feeds: [] })),
      Match.when('/api/calendar/events', () => Response.json([])),
      Match.when(`/api/calendar/day-notes/${dateIso}`, () =>
        Response.json({ dateIso, text: 'Example pinned note', strokes: [], updatedAtMs: initialNowMs })
      ),
      Match.orElse(() => new Response(null, { status: 404 }))
    )
    return HttpClientResponse.fromWeb(request, response)
  })
).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl('https://hub.example')))

const apiLayer = HubApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, fakeHttp)))
const services = AppServicesLayer.pipe(Layer.provide(apiLayer))

const renderRoute = (url: string) => {
  const props = Router.currentRoute(AppRoute).pipe(
    Effect.map((route) => ({ route, todayIso: dateIso, offsetMinutes: 0, initialNowMs }))
  )
  return HtmlServer.renderToHtml(App, props).pipe(Effect.provide([Router.static({ routes: AppRoute, url }), services]))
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

it.effect('renders the wall board with its E-Ink control and pinned note', () =>
  Effect.gen(function* () {
    const page = yield* renderRoute('/board')
    assert.include(page.head, 'Wall Board')
    assert.include(page.html, 'E-Ink Mode')
    assert.include(page.html, 'Example pinned note')
    assert.include(page.html, 'Weekend')
    assert.include(page.html, 'bg-[#F4EFE6]')
    assert.include(page.html, 'border-[#D6CEC0]')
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

it.effect('toggles the wall board into high-contrast mode', () =>
  Effect.gen(function* () {
    const board = yield* TestHost.mount(BoardPage, { offsetMinutes: 0, initialNowMs })
    yield* TestHost.settle
    board.send(BoardPageMessage.ToggledHighContrast())
    yield* TestHost.settle
    assert.strictEqual(board.model()?.highContrast, true)
    assert.include(board.text(), 'E-Ink: On')
  }).pipe(Effect.provide([TestHost.layer(), services]))
)

it.effect('rejects palm input and lets the user undo or clear ink without losing text', () =>
  Effect.gen(function* () {
    const pad = yield* TestHost.mount(InkScratchpad, { dateIso, heading: 'Day note', compact: false })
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
