import { CalendarMember, CalendarRpcGroup, calendarRpcHandlersLayer } from '@garage/calendar'
import { ChecklistRpcGroup, checklistRpcHandlersLayer } from '@garage/checklists'
import { SuiteSettingsRpcGroup } from '@garage/theme/contracts'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Layer from 'effect/Layer'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { hubBootstrapHandler } from './bootstrap.js'
import { HouseholdNotFoundError, HouseholdRepoError, HouseholdValidationError } from './errors.js'
import { HubChangeEvent } from './events.js'
import type { HubEventBus } from './events.js'
import { ExternalFeedItem } from './feed.js'
import { HubSettings, MemberWrite } from './household-schema.js'
import type { HouseholdRepo } from './household.js'

const HubBootstrap = Schema.Struct({
  members: Schema.Array(CalendarMember),
  settings: HubSettings,
  demoMode: Schema.Boolean,
  googleOAuthConfigured: Schema.Boolean,
  feeds: Schema.Array(ExternalFeedItem),
})

const HubMetaRpcGroup = RpcGroup.make(
  Rpc.make('hub.bootstrap', { success: HubBootstrap, error: HouseholdRepoError }),
  Rpc.make('hub.saveMember', {
    payload: MemberWrite,
    success: CalendarMember,
    error: Schema.Union([HouseholdRepoError, HouseholdValidationError]),
  }),
  Rpc.make('hub.deleteMember', {
    payload: Schema.Struct({ id: Schema.NonEmptyString }),
    success: Schema.Void,
    error: Schema.Union([HouseholdNotFoundError, HouseholdRepoError]),
  }),
  Rpc.make('hub.updateSettings', {
    payload: HubSettings,
    success: HubSettings,
    error: Schema.Union([HouseholdRepoError, HouseholdValidationError]),
  }),
  Rpc.make('hub.subscribeUpdates', { success: HubChangeEvent, stream: true })
)

export const HubRpcGroup = CalendarRpcGroup.merge(ChecklistRpcGroup).merge(HubMetaRpcGroup).merge(SuiteSettingsRpcGroup)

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

export const hubRpcRoutes = ({
  demoMode,
  googleOAuthConfigured,
  bus,
  household,
}: {
  demoMode: boolean
  googleOAuthConfigured: boolean
  bus: HubEventBus['Service']
  household: HouseholdRepo['Service']
}) => {
  const publishHousehold = bus.publish('household')
  const handlers = Layer.mergeAll(
    calendarRpcHandlersLayer(bus.publish),
    checklistRpcHandlersLayer(() => bus.publish('checklists')),
    SuiteSettingsRpcGroup.toLayer({
      'garage.suiteSettings': () =>
        Effect.gen(function* () {
          const { timezone, themePreset, customBgHex, customAccentHex } = yield* household.getSettings()
          const members = yield* household.listMembers()
          return { timezone, themePreset, customBgHex, customAccentHex, members }
        }).pipe(Effect.mapError(({ message }) => message)),
    }),
    HubMetaRpcGroup.toLayer(
      Effect.map(hubBootstrapHandler(demoMode, googleOAuthConfigured, household), (bootstrap) => ({
        'hub.bootstrap': bootstrap,
        'hub.saveMember': (write) => household.saveMember(write).pipe(Effect.tap(publishHousehold)),
        'hub.deleteMember': ({ id }) => household.deleteMember(id).pipe(Effect.tap(publishHousehold)),
        'hub.updateSettings': (write) => household.updateSettings(write).pipe(Effect.tap(publishHousehold)),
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
