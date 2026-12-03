import * as Effect from 'effect/Effect'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'

import type { ChecklistApiGroup } from './api.js'
import { ChecklistRepo } from './repo.js'

export const checklistHandlers = <const ApiId extends string>(
  api: Pick<HttpApi.HttpApi<ApiId, typeof ChecklistApiGroup>, 'identifier' | 'groups' | 'annotations'>
) => {
  const checklistApi = HttpApi.make(api.identifier).add(api.groups.checklists).annotateMerge(api.annotations)
  return HttpApiBuilder.group(checklistApi, 'checklists', (handlers) =>
    Effect.gen(function* () {
      const repo = yield* ChecklistRepo
      return handlers
        .handle('listChecklists', () => repo.listChecklists())
        .handle('createChecklist', ({ payload }) => repo.createChecklist(payload))
        .handle('updateChecklist', ({ params, payload }) => repo.updateChecklist(params.id, payload))
        .handle('deleteChecklist', ({ params }) => repo.deleteChecklist(params.id))
        .handle('getChecklistWeek', ({ params, query }) => repo.getChecklistWeek(params.id, query))
        .handle('toggleCheck', ({ params, payload }) => repo.toggleCheck(params.id, payload))
    })
  )
}
