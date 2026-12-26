import './index.css'
import './mobile.css'
import { BrowserHost } from '@effect/ui/html'
import { initialBrowserTheme } from '@garage/theme'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'

import { CubeCommandsLayer, CubeWebApi } from './api.js'
import { App } from './App.js'
import { ScanCube } from './camera.js'

const initialProps = Effect.gen(function* () {
  const now = yield* DateTime.now
  return {
    initialSeed: DateTime.toEpochMillis(now) % 100_000,
    initialTheme: initialBrowserTheme('hub-theme'),
  }
})

const protocol = RpcClient.layerProtocolHttp({ url: '/api/rpc' }).pipe(
  Layer.provide([FetchHttpClient.layer, RpcSerialization.layerJson])
)
const apiLayer = CubeWebApi.layer.pipe(Layer.provide([FetchHttpClient.layer, protocol]))
const runtime = CubeCommandsLayer.pipe(Layer.provide(apiLayer))

const mountRoot = Effect.gen(function* () {
  const container = document.getElementById('app')
  if (container === null) {
    yield* Effect.logError('Cube Coach root container #app not found')
    return
  }
  return yield* Layer.launch(
    BrowserHost.mount(App, initialProps, container).pipe(Layer.provide([runtime, ScanCube.layer]))
  )
})

// oxlint-disable-next-line enfect/effect-run-in-body -- Browser entry point owns the runtime.
Effect.runFork(mountRoot)
