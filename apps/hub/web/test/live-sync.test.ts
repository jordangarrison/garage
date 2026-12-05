import { Router } from '@effect/ui'
import { TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { Checklist } from '@garage/checklists'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Queue from 'effect/Queue'
import * as Ref from 'effect/Ref'
import * as Stream from 'effect/Stream'
import * as TestClock from 'effect/testing/TestClock'

import { HubApi } from '../src/api.js'
import { App } from '../src/App.js'
import { AppRoute } from '../src/routes.js'
import { defaultHubSettings } from '../src/rpc.js'
import type { HubChangeEvent } from '../src/rpc.js'
import { AppServicesLayer } from '../src/services.js'
import { hubTestApi } from './rpc-fixture.js'

it.effect('live updates refetch only the affected queries, including after the stream ends', () =>
  Effect.gen(function* () {
    const updates = yield* Queue.unbounded<Option.Option<typeof HubChangeEvent.Type>>()
    const publish = (update: Option.Option<typeof HubChangeEvent.Type>) =>
      Queue.offer(updates, update).pipe(Effect.andThen(Effect.yieldNow), Effect.andThen(TestHost.settle))
    const subscribed = yield* Queue.unbounded<void>()
    const initial = { bootstrap: 0, calendar: 0, sources: 0, dayNote: 0, checklists: 0, checklistWeek: 0 }
    const calls = yield* Ref.make(initial)
    const count = (name: keyof typeof initial) =>
      Ref.update(calls, (current) => ({ ...current, [name]: current[name] + 1 }))
    const pinned = Checklist.make({
      id: 'desk-reset',
      title: 'Desk Reset',
      subtitle: '',
      schedule: 'daily',
      pinnedToBoard: true,
      items: [{ id: 'wipe', label: 'Wipe desk', sortOrder: 0 }],
      createdAtMs: 100,
      updatedAtMs: 100,
    })
    const rpc = hubTestApi(
      Effect.succeed({
        'hub.bootstrap': () =>
          count('bootstrap').pipe(
            Effect.andThen(Ref.get(calls)),
            Effect.map(({ bootstrap }) => ({
              members: [],
              settings:
                bootstrap > 1
                  ? { ...defaultHubSettings, hubTitle: 'Updated Hub', themePreset: 'pink', timezone: 'America/Chicago' }
                  : { ...defaultHubSettings, hubTitle: 'Original Hub' },
              demoMode: false,
              googleOAuthConfigured: false,
              feeds: [],
            }))
          ),
        'calendar.listEvents': () => count('calendar').pipe(Effect.as([])),
        'calendar.listSources': () => count('sources').pipe(Effect.as([])),
        'calendar.getDayNote': () => count('dayNote').pipe(Effect.as(null)),
        'checklists.list': () => count('checklists').pipe(Effect.as([pinned])),
        'checklists.getWeek': ({ id, weekStartIso }) =>
          count('checklistWeek').pipe(Effect.as({ checklistId: id, weekStartIso, checks: [] })),
      })
    )
    const api = Layer.effect(
      HubApi,
      Effect.map(HubApi, (service) => ({
        ...service,
        subscribeUpdates: Stream.fromQueue(updates).pipe(
          Stream.takeWhile(Option.isSome),
          Stream.map((update) => update.value),
          Stream.onStart(Queue.offer(subscribed, undefined))
        ),
      }))
    ).pipe(Layer.provide(rpc))
    const services = AppServicesLayer.pipe(Layer.provideMerge(api))
    const runtime = Layer.mergeAll(Router.memory({ routes: AppRoute, url: '/' }), TestHost.layer(), services)
    const props = { route: AppRoute.Home(), offsetMinutes: 0, initialNowMs: 1_796_472_000_000 }

    yield* Effect.gen(function* () {
      const root = yield* TestHost.mount(App, props)
      const expectCalls = (expected: typeof initial) =>
        Ref.get(calls).pipe(
          Effect.map((actual) => assert.deepStrictEqual(actual, expected, TestHost.formatLog(root.log())))
        )
      yield* TestHost.settle
      yield* Queue.take(subscribed)
      const baseline = { bootstrap: 1, calendar: 1, sources: 1, dayNote: 1, checklists: 1, checklistWeek: 1 }
      yield* expectCalls(baseline)
      assert.include(root.text(), 'Original Hub')

      yield* publish(Option.some({ scope: 'calendar', atMs: 100 }))
      const calendarRefreshed = { ...baseline, calendar: 2, sources: 2 }
      yield* expectCalls(calendarRefreshed)

      yield* publish(Option.some({ scope: 'dayNote', atMs: 200 }))
      yield* expectCalls({ ...calendarRefreshed, dayNote: 2 })

      yield* publish(Option.none())
      yield* TestClock.adjust('1 second')
      yield* Queue.take(subscribed)
      yield* publish(Option.some({ scope: 'checklists', atMs: 300 }))
      const refreshed = { ...calendarRefreshed, dayNote: 2, checklists: 2, checklistWeek: 2 }
      yield* expectCalls(refreshed)

      yield* publish(Option.some({ scope: 'household', atMs: 400 }))
      yield* expectCalls({ ...refreshed, bootstrap: 2 })
      assert.include(root.text(), 'Updated Hub')
      assert.strictEqual(root.model()?.settings.themePreset, 'pink')
      assert.strictEqual(root.model()?.settings.timezone, 'America/Chicago')
    }).pipe(Effect.provide(runtime))
  })
)
