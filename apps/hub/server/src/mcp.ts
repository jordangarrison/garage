import { CalendarMember, calendarMcpTools } from '@garage/calendar'
import { checklistMcpTools } from '@garage/checklists'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpServer from 'effect/ai/McpServer'
import * as Tool from 'effect/ai/Tool'
import * as Toolkit from 'effect/ai/Toolkit'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'
import * as Schema from 'effect/Schema'

import { HouseholdRepoError } from './errors.js'
import type { HubEventBus } from './events.js'
import { HubSettings } from './household-schema.js'
import { HouseholdRepo } from './household.js'

const HouseholdToolkit = Toolkit.make(
  Tool.make('list_household_members', {
    description: 'List household members with their display names and colors.',
    success: Schema.Array(CalendarMember),
    failure: HouseholdRepoError,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true),
  Tool.make('get_hub_settings', {
    description: 'Read the shared Hub display settings.',
    success: HubSettings,
    failure: HouseholdRepoError,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true)
)

const householdMcpTools = McpServer.toolkit(HouseholdToolkit).pipe(
  Layer.provide(
    HouseholdToolkit.toLayer(
      Effect.map(HouseholdRepo, (repo) => ({
        list_household_members: repo.listMembers,
        get_hub_settings: repo.getSettings,
      }))
    )
  )
)

const mcpBearerGuard = (token: Redacted.Redacted<string>) => {
  const expected = `Bearer ${Redacted.value(token)}`
  const unauthorized = HttpServerResponse.empty({ status: 401, headers: { 'www-authenticate': 'Bearer' } })
  return HttpRouter.middleware((next) =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest
      if (headers['authorization'] !== expected) {
        return unauthorized
      }
      return yield* next
    })
  ).layer
}

export const hubMcpRoutes = ({
  bus,
  token,
}: {
  bus: HubEventBus['Service']
  token: Option.Option<Redacted.Redacted<string>>
}) =>
  McpServer.layerHttp({
    name: 'garage-hub',
    version: '0.1.0',
    path: '/mcp',
    protocols: [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18, McpProtocol.v2025_03_26],
    registrations: Layer.mergeAll(
      calendarMcpTools({ onChange: bus.publish }),
      checklistMcpTools({ onChange: () => bus.publish('checklists') }),
      householdMcpTools
    ),
  }).pipe(Layer.provide(Option.match(token, { onNone: () => Layer.empty, onSome: mcpBearerGuard })))
