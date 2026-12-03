import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint'
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup'
import * as Schema from 'effect/Schema'

export const HubHealth = Schema.Struct({
  ok: Schema.Literal(true),
  demoMode: Schema.Boolean,
})

const HubMetaApiGroup = HttpApiGroup.make('hub')
  .add(HttpApiEndpoint.get('health', '/health', { success: HubHealth }))
  .prefix('/api/hub')

export const HubApi = HttpApi.make('hub').add(HubMetaApiGroup)
