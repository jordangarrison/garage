import { CalendarRpcGroup, calendarRpcHandlersLayer } from '@garage/calendar'
import { ChecklistRpcGroup, checklistRpcHandlersLayer } from '@garage/checklists'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Layer from 'effect/Layer'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Stream from 'effect/Stream'

import { HubBootstrap } from './api.js'
import { hubBootstrapHandler } from './bootstrap.js'
import { HubChangeEvent } from './events.js'
import type { HubEventBus } from './events.js'

export { HubChangeEvent } from './events.js'

const HubMetaRpcGroup = RpcGroup.make(
  Rpc.make('hub.bootstrap', { success: HubBootstrap }),
  Rpc.make('hub.subscribeUpdates', { success: HubChangeEvent, stream: true })
)

export const HubRpcGroup = CalendarRpcGroup.merge(ChecklistRpcGroup).merge(HubMetaRpcGroup)

const rpcOriginGuard = HttpRouter.middleware((next) =>
  Effect.gen(function* () {
    const { headers } = yield* HttpServerRequest.HttpServerRequest
    const { origin, host } = headers
    // Browsers send Origin on upgrades. Native clients may omit it. Proxies must preserve Host.
    if (origin !== undefined && (host === undefined || (origin !== `http://${host}` && origin !== `https://${host}`))) {
      return HttpServerResponse.empty({ status: 403 })
    }
    return yield* next
  })
).layer

export const hubRpcRoutes = ({ demoMode, bus }: { demoMode: boolean; bus: HubEventBus['Service'] }) => {
  const handlers = Layer.mergeAll(
    calendarRpcHandlersLayer(bus.publish),
    checklistRpcHandlersLayer(() => bus.publish('checklists')),
    HubMetaRpcGroup.toLayer(
      Effect.map(hubBootstrapHandler(demoMode), (bootstrap) => ({
        'hub.bootstrap': bootstrap,
        'hub.subscribeUpdates': () => Stream.unwrap(bus.subscribe),
      }))
    )
  )

  return Layer.merge(
    RpcServer.layerHttp({ group: HubRpcGroup, path: '/rpc', protocol: 'websocket' }).pipe(
      Layer.provide(RpcSerialization.layerJson)
    ),
    RpcServer.layerHttp({ group: HubRpcGroup, path: '/rpc/http', protocol: 'http' }).pipe(
      Layer.provide(RpcSerialization.layerNdjson)
    )
  ).pipe(Layer.provide([handlers, rpcOriginGuard]))
}
