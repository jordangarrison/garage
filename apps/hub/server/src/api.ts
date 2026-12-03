import { CalendarApiGroup, CalendarMember } from '@garage/calendar'
import { ChecklistApiGroup } from '@garage/checklists'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint'
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup'
import * as Schema from 'effect/Schema'

import { ExternalFeedItem } from './feed.js'

export const HubHealth = Schema.Struct({
  ok: Schema.Literal(true),
  demoMode: Schema.Boolean,
})

export const HubBootstrap = Schema.Struct({
  members: Schema.Array(CalendarMember),
  demoMode: Schema.Boolean,
  feeds: Schema.Array(ExternalFeedItem),
})

const HubMetaApiGroup = HttpApiGroup.make('hub')
  .add(
    HttpApiEndpoint.get('health', '/health', { success: HubHealth }),
    HttpApiEndpoint.get('bootstrap', '/bootstrap', { success: HubBootstrap })
  )
  .prefix('/api/hub')

export const HubApi = HttpApi.make('hub').add(CalendarApiGroup, ChecklistApiGroup, HubMetaApiGroup)
