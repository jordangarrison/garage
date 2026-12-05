import * as Effect from 'effect/Effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import type * as Rpc from 'effect/rpc/Rpc'
import * as RpcClient from 'effect/rpc/RpcClient'
import type * as RpcGroup from 'effect/rpc/RpcGroup'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Stream from 'effect/Stream'

import { HubApi } from '../src/api.js'
import { defaultHubSettings, HubRpcGroup } from '../src/rpc.js'

const unexpected = Effect.die(new Error('Unexpected RPC call in test'))
const defaults = HubRpcGroup.of({
  'hub.bootstrap': () =>
    Effect.succeed({
      members: [],
      settings: defaultHubSettings,
      demoMode: false,
      googleOAuthConfigured: false,
      feeds: [],
    }),
  'hub.saveMember': () => unexpected,
  'hub.deleteMember': () => unexpected,
  'hub.updateSettings': () => unexpected,
  'hub.subscribeUpdates': () => Stream.never,
  'calendar.listEvents': () => Effect.succeed([]),
  'calendar.getEvent': () => unexpected,
  'calendar.createEvent': () => unexpected,
  'calendar.updateEvent': () => unexpected,
  'calendar.deleteEvent': () => unexpected,
  'calendar.listDayNotes': () => Effect.succeed([]),
  'calendar.getDayNote': () => Effect.succeed(null),
  'calendar.upsertDayNote': () => unexpected,
  'calendar.listSources': () => Effect.succeed([]),
  'calendar.triggerSync': () => unexpected,
  'calendar.updateSource': () => unexpected,
  'calendar.disconnectSource': () => unexpected,
  'checklists.list': () => Effect.succeed([]),
  'checklists.create': () => unexpected,
  'checklists.update': () => unexpected,
  'checklists.delete': () => unexpected,
  'checklists.getWeek': () => unexpected,
  'checklists.toggleCheck': () => unexpected,
})

type Handlers = {
  readonly [Procedure in RpcGroup.Rpcs<typeof HubRpcGroup> as Procedure['_tag']]?: Rpc.ToHandlerFn<Procedure, never>
}

export const hubTestApi = (handlers: Effect.Effect<Handlers>) => {
  const routes = RpcServer.layerHttp({ group: HubRpcGroup, path: '/rpc/http', protocol: 'http' }).pipe(
    Layer.provide([
      HubRpcGroup.toLayer(Effect.map(handlers, (overrides) => ({ ...defaults, ...overrides }))),
      RpcSerialization.layerNdjson,
    ])
  )
  const http = Layer.effect(
    HttpClient.HttpClient,
    Effect.map(
      Effect.acquireRelease(
        Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
        ({ dispose }) => Effect.promise(dispose)
      ),
      ({ handler }) =>
        HttpClient.make((request) =>
          HttpClientRequest.toWeb(request).pipe(
            Effect.orDie,
            Effect.flatMap((webRequest) => Effect.promise(() => handler(webRequest))),
            Effect.map((response) => HttpClientResponse.fromWeb(request, response))
          )
        )
    )
  )
  const protocol = RpcClient.layerProtocolHttp({ url: 'http://localhost/rpc/http' }).pipe(
    Layer.provide([http, RpcSerialization.layerNdjson])
  )
  return HubApi.layer.pipe(Layer.provide(protocol))
}
