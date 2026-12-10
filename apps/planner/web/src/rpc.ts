import { PlannerRpcGroup } from '@garage/planner'
import { PlannerSuiteSettingsRpcGroup } from '@garage/theme/contracts'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

export const PlannerChange = Schema.Struct({ scope: Schema.Literal('planner') })
export const PlannerWebRpcGroup = PlannerRpcGroup.merge(
  RpcGroup.make(Rpc.make('planner.subscribe', { success: PlannerChange, stream: true }))
).merge(PlannerSuiteSettingsRpcGroup)
