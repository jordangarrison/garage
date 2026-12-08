import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint'
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup'
import * as Schema from 'effect/Schema'

export const PlannerHealth = Schema.Struct({
  ok: Schema.Literal(true),
  demoMode: Schema.Boolean,
})

const PlannerApiGroup = HttpApiGroup.make('planner')
  .add(HttpApiEndpoint.get('health', '/health', { success: PlannerHealth }))
  .prefix('/api/planner')

export const PlannerApi = HttpApi.make('planner').add(PlannerApiGroup)
