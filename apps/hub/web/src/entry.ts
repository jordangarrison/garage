import './index.css'
import { Router } from '@effect/ui'
import { BrowserHost, BrowserRouter } from '@effect/ui/html'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Socket from 'effect/socket/Socket'

import { HubApi } from './api.js'
import { App } from './App.js'
import { dateIsoFromEpochMs, localOffsetMinutes } from './calendar-math.js'
import { AppRoute } from './routes.js'
import { AppServicesLayer } from './services.js'
import serviceWorkerUrl from './sw.js?url&no-inline'
import { initialBrowserTheme } from './theme.js'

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
    initialTheme: initialBrowserTheme(),
  }
})

const rpcSocketUrl = Effect.sync(() => {
  const url = new URL('/rpc', location.origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
})

const HubSocketLayer = Socket.layerWebSocket(rpcSocketUrl).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal))
const HubRpcProtocolLayer = RpcClient.layerProtocolSocket().pipe(
  Layer.provide([RpcSerialization.layerJson, HubSocketLayer])
)

const HubApiLayer = HubApi.layer.pipe(Layer.provide(HubRpcProtocolLayer))

const RuntimeLayer = Layer.mergeAll(
  BrowserRouter.layer({ routes: AppRoute }),
  AppServicesLayer.pipe(Layer.provideMerge(HubApiLayer))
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
