import { Router } from '@effect/ui'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { Checklist, ChecklistWrite, ToggleCheckWrite } from '@garage/checklists'
import type { ChecklistCheck } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Schema from 'effect/Schema'
import * as TestClock from 'effect/testing/TestClock'

import { HubApi } from '../src/api.js'
import { App } from '../src/App.js'
import { buildChecklistWrite } from '../src/checklist-helpers.js'
import { AppRoute } from '../src/routes.js'
import { AppServicesLayer } from '../src/services.js'

const todayIso = '2026-12-05'
const initialNowMs = 1_796_472_000_000
const pinned = Checklist.make({
  id: 'desk/reset',
  title: 'Desk Reset',
  subtitle: 'Ready for tomorrow',
  schedule: 'daily',
  pinnedToBoard: true,
  items: [{ id: 'wipe', label: 'Wipe desk', sortOrder: 0 }],
  createdAtMs: 100,
  updatedAtMs: 100,
})
const unpinned = Checklist.make({
  ...pinned,
  id: 'supply',
  title: 'Supply Check',
  schedule: 'weekdays',
  subtitle: '',
  pinnedToBoard: false,
  items: [{ id: 'paper', label: 'Restock paper', sortOrder: 0 }],
})
const newChecklistWrite = ChecklistWrite.make({
  title: 'Room Reset',
  subtitle: 'Before leaving',
  schedule: 'daily',
  pinnedToBoard: true,
  items: ['Close the window', 'Switch off the light'],
})
const newChecklist = Checklist.make({
  ...newChecklistWrite,
  id: 'room',
  items: [
    { id: 'window', label: 'Close the window', sortOrder: 0 },
    { id: 'light', label: 'Switch off the light', sortOrder: 1 },
  ],
  createdAtMs: 200,
  updatedAtMs: 200,
})

const fakeClient = Layer.sync(HttpClient.HttpClient, () => {
  let checklists: ReadonlyArray<Checklist> = [pinned, unpinned]
  let checks: ReadonlyArray<ChecklistCheck> = []
  return HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const response = yield* Match.value(`${request.method} ${url.pathname}`).pipe(
        Match.when('GET /api/hub/bootstrap', () =>
          Effect.succeed(Response.json({ members: [], demoMode: false, feeds: [] }))
        ),
        Match.when('GET /api/calendar/events', () => Effect.succeed(Response.json([]))),
        Match.when(`GET /api/calendar/day-notes/${todayIso}`, () => Effect.succeed(Response.json(null))),
        Match.when('GET /api/checklists', () => Effect.succeed(Response.json(checklists))),
        Match.when('GET /api/checklists/desk%2Freset/week', () =>
          Effect.sync(() => {
            const weekStartIso = url.searchParams.get('weekStartIso')
            assert.include(['2026-11-30', '2026-12-07'], weekStartIso)
            return Response.json({
              checklistId: pinned.id,
              weekStartIso,
              checks: weekStartIso === '2026-11-30' ? checks : [],
            })
          })
        ),
        Match.when('GET /api/checklists/supply/week', () =>
          Effect.succeed(
            Response.json({ checklistId: unpinned.id, weekStartIso: url.searchParams.get('weekStartIso'), checks: [] })
          )
        ),
        Match.when('GET /api/checklists/room/week', () =>
          Effect.succeed(
            Response.json({
              checklistId: newChecklist.id,
              weekStartIso: url.searchParams.get('weekStartIso'),
              checks: [],
            })
          )
        ),
        Match.when('PUT /api/checklists/desk%2Freset/checks', () =>
          Effect.gen(function* () {
            const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
            const body = yield* Effect.promise(() => webRequest.json())
            const payload = yield* Schema.decodeUnknownEffect(ToggleCheckWrite)(body).pipe(Effect.orDie)
            assert.strictEqual(payload.itemId, 'wipe')
            assert.strictEqual(payload.dateIso, todayIso)
            const check = { ...payload, checklistId: pinned.id, updatedAtMs: 300 }
            checks = [check]
            return Response.json(check)
          })
        ),
        Match.when('POST /api/checklists', () =>
          Effect.gen(function* () {
            const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
            const body = yield* Effect.promise(() => webRequest.json())
            const payload = yield* Schema.decodeUnknownEffect(ChecklistWrite)(body).pipe(Effect.orDie)
            assert.deepStrictEqual(payload, newChecklistWrite)
            checklists = Arr.append(checklists, newChecklist)
            return Response.json(newChecklist, { status: 201 })
          })
        ),
        Match.when('PUT /api/checklists/room', () =>
          Effect.gen(function* () {
            const webRequest = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
            const body = yield* Effect.promise(() => webRequest.json())
            const payload = yield* Schema.decodeUnknownEffect(ChecklistWrite)(body).pipe(Effect.orDie)
            assert.deepStrictEqual(payload, { ...newChecklistWrite, title: 'Closing Routine' })
            const updated = { ...newChecklist, title: payload.title }
            checklists = Arr.map(checklists, (checklist) => (checklist.id === updated.id ? updated : checklist))
            return Response.json(updated)
          })
        ),
        Match.when('DELETE /api/checklists/room', () =>
          Effect.sync(() => {
            checklists = Arr.filter(checklists, (checklist) => checklist.id !== newChecklist.id)
            return new Response(null, { status: 204 })
          })
        ),
        Match.orElse(() => Effect.succeed(new Response(null, { status: 404 })))
      )
      return HttpClientResponse.fromWeb(request, response)
    })
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl('https://hub.example')))
})

const playRoute = Effect.fn('test.playRoute')(function* (url: string) {
  const props = Router.currentRoute(AppRoute).pipe(
    Effect.map((route) => ({ route, todayIso, initialNowMs, offsetMinutes: 0 }))
  )
  const services = AppServicesLayer.pipe(Layer.provide(HubApi.layer), Layer.provide(fakeClient))
  const context = yield* Layer.build(
    Layer.mergeAll(Router.memory({ routes: AppRoute, url }), services, TestHost.layer())
  )
  return yield* HtmlPlay.make(App, props).pipe(Effect.provide(context))
})

it('requires a title and at least one nonblank reminder', () => {
  const { items: _items, ...fields } = newChecklistWrite
  assert.deepStrictEqual(buildChecklistWrite({ ...fields, title: '  ', itemLines: 'Check supplies' }), {
    ok: false,
    error: 'Enter a title for this checklist.',
  })
  assert.deepStrictEqual(buildChecklistWrite({ ...fields, itemLines: ' \r\n\n ' }), {
    ok: false,
    error: 'Enter at least one reminder.',
  })
})

it.effect('shows pinned checklists on Home and Wall Board and keeps checks touchable in E-Ink mode', () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(initialNowMs)
    const home = yield* playRoute('/')
    yield* home.expect(HtmlLocator.role('link', { name: 'Manage all' })).toHaveCount(1)
    yield* home.expect(Locator.text('Desk Reset', { exact: true })).toHaveCount(1)
    yield* home.expect(Locator.text('Supply Check', { exact: true })).toBeAbsent()

    const board = yield* playRoute('/board')
    yield* board.expect(Locator.text('Desk Reset', { exact: true })).toHaveCount(1)
    yield* board.expect(Locator.text('Supply Check', { exact: true })).toBeAbsent()
    yield* board.expect(HtmlLocator.role('heading', { name: 'Daily Reminders' })).toBeAbsent()
    yield* board.expect(Locator.text('Week of')).toBeAbsent()
    yield* board.click('E-Ink Mode')
    yield* board.expect(Locator.attr('data-high-contrast', 'true')).toHaveCount(1)
    yield* board.click(HtmlLocator.role('button', { name: 'Wipe desk, Saturday, December 5, 2026' }))
    yield* board.expect(Locator.attr('aria-pressed', 'true')).toHaveCount(2)
  })
)

it.effect('loads the chosen Monday week and keeps checks separate across weeks', () =>
  Effect.gen(function* () {
    const play = yield* playRoute('/reminders')
    yield* play.expect(Locator.text('Desk Reset', { exact: true })).toHaveCount(1)
    yield* play.expect(Locator.text('Supply Check', { exact: true })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('columnheader', { name: 'Sat' })).toHaveCount(1)
    yield* play.expect(Locator.attr('aria-current', 'date')).toHaveText('Sat')

    const saturday = HtmlLocator.role('button', { name: 'Wipe desk, Saturday, December 5, 2026' })
    yield* play.click(saturday)
    yield* play.expect(Locator.attr('aria-pressed', 'true')).toHaveCount(1)
    yield* play.click('Next Week')
    yield* play.expect(HtmlLocator.role('heading', { name: 'Week of Monday, December 7, 2026' })).toHaveCount(1)
    yield* play.expect(Locator.attr('aria-current', 'date')).toBeAbsent()
    yield* play.expect(Locator.attr('aria-pressed', 'true')).toBeAbsent()
    yield* play.click('Prev Week')
    yield* play.expect(Locator.attr('aria-pressed', 'true')).toHaveCount(1)
    yield* play.click(saturday)
    yield* play.expect(Locator.attr('aria-pressed', 'true')).toBeAbsent()
  })
)

it.effect('creates, edits, and deletes a checklist from the reminders page', () =>
  Effect.gen(function* () {
    const play = yield* playRoute('/reminders')
    const title = HtmlLocator.label('Title', { exact: true })
    yield* play.click('+ New Checklist')
    yield* play.submit(title)
    yield* play.expect(HtmlLocator.role('alert')).toHaveText('Enter a title for this checklist.')
    yield* play.type(title, ' Room Reset  ')
    yield* play.type(HtmlLocator.label('Subtitle (optional)'), '  Before leaving ')
    yield* play.change(HtmlLocator.role('combobox', { name: 'Schedule' }), 'daily')
    yield* play.change(HtmlLocator.role('checkbox', { name: 'Pin to Home & Wall Board' }), { checked: true })
    yield* play.type(
      HtmlLocator.role('textbox', { name: /^Reminders/u }),
      ' Close the window\r\n\r\n Switch off the light '
    )
    yield* play.submit(title)
    yield* play.expect(Locator.text('Room Reset', { exact: true })).toHaveCount(1)
    yield* play.click(HtmlLocator.role('button', { name: 'Edit Room Reset' }))
    yield* play.expect(title).toHaveValue('Room Reset')
    yield* play.type(title, 'Closing Routine')
    yield* play.submit(title)
    yield* play.expect(Locator.text('Closing Routine', { exact: true })).toHaveCount(1)
    yield* play.click(HtmlLocator.role('button', { name: 'Edit Closing Routine' }))
    yield* play.click('Delete…')
    yield* play.click('Keep checklist')
    yield* play.expect(Locator.text('Delete this checklist and all of its saved checks?', { exact: true })).toBeAbsent()
    yield* play.click('Delete…')
    yield* play.click('Delete checklist')
    yield* play.expect(Locator.text('Closing Routine', { exact: true })).toBeAbsent()
  })
)
