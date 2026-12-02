import './index.css'
import { Router } from '@effect/ui'
import { BrowserHost, BrowserRouter } from '@effect/ui/html'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'

import { HubApi } from './api.js'
import { App } from './App.js'
import { dateIsoFromEpochMs, localOffsetMinutes } from './calendar-math.js'
import { AppRoute } from './routes.js'
import { AppServicesLayer } from './services.js'
import serviceWorkerUrl from './sw.js?url&no-inline'

const registerServiceWorker = Effect.sync(() => {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register(serviceWorkerUrl).catch(() => undefined)
  }
})

const initialProps = Effect.gen(function* () {
  const route = yield* Router.currentRoute(AppRoute)
  const now = yield* DateTime.now
  const offsetMinutes = localOffsetMinutes(now)
  const initialNowMs = DateTime.toEpochMillis(now)
  const todayIso = dateIsoFromEpochMs({ epochMs: initialNowMs, offsetMinutes })
  return {
    route,
    todayIso,
    offsetMinutes,
    initialNowMs,
  }
})

const HubApiLayer = HubApi.layer.pipe(Layer.provide(FetchHttpClient.layer))

const RuntimeLayer = Layer.mergeAll(
  BrowserRouter.layer({ routes: AppRoute }),
  AppServicesLayer.pipe(Layer.provide(HubApiLayer))
)

const mountRoot = Effect.gen(function* () {
  yield* registerServiceWorker
  const container = Option.fromNullishOr(document.getElementById('app'))
  if (Option.isNone(container)) {
    yield* Effect.logError('Garage Hub root container #app not found')
    return
  }
  const Main = BrowserHost.mount(App, initialProps, container.value).pipe(Layer.provide(RuntimeLayer))
  return yield* Layer.launch(Main)
})

// oxlint-disable-next-line enfect/effect-run-in-body -- Browser entry point owns the runtime.
Effect.runFork(mountRoot)
