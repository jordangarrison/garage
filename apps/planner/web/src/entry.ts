import './index.css'
import { Router } from '@effect/ui'
import { BrowserHost, BrowserRouter } from '@effect/ui/html'
import { initialBrowserTheme, readSuiteThemeSettings } from '@garage/theme'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Socket from 'effect/socket/Socket'
import * as Str from 'effect/String'

import { PlannerApi } from './api.js'
import { App } from './App.js'
import { plannerSocketUrl } from './base-path.js'
import { AppRoute } from './routes.js'
import { AppServicesLayer } from './services.js'

const initialProps = Effect.gen(function* () {
  const route = yield* Router.currentRoute(AppRoute)
  const now = yield* DateTime.now
  return {
    route,
    nowMs: DateTime.toEpochMillis(now),
    initialTheme: initialBrowserTheme('planner-theme'),
    initialPalette: readSuiteThemeSettings(),
  }
})

const base = import.meta.env.BASE_URL
const rpcSocketUrl = Effect.sync(() => plannerSocketUrl({ base, origin: location.origin }))
const socket = Socket.layerWebSocket(rpcSocketUrl).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal))
const protocol = RpcClient.layerProtocolSocket().pipe(Layer.provide([RpcSerialization.layerJson, socket]))
const api = PlannerApi.layer.pipe(Layer.provide(protocol))
const runtime = Layer.mergeAll(
  BrowserRouter.layer(base === '/' ? { routes: AppRoute } : { routes: AppRoute, base: Str.slice(0, -1)(base) }),
  AppServicesLayer.pipe(Layer.provideMerge(api))
)

const mountRoot = Effect.gen(function* () {
  const container = document.getElementById('app')
  if (container === null) {
    yield* Effect.logError('Planner root container #app not found')
    return
  }
  return yield* Layer.launch(BrowserHost.mount(App, initialProps, container).pipe(Layer.provide(runtime)))
})

// oxlint-disable-next-line enfect/effect-run-in-body -- Browser entry point owns the runtime.
Effect.runFork(mountRoot)
