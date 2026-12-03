import * as Effect from 'effect/Effect'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'

import type { ChecklistApiGroup } from './api.js'
import { ChecklistRepo } from './repo.js'
import { ChecklistRpcGroup } from './rpc.js'
import type { ChecklistWrite, ToggleCheckWrite } from './schema.js'

type OnChecklistChange = () => Effect.Effect<void>

const makeChecklistOperations = (onChange: OnChecklistChange) =>
  Effect.map(ChecklistRepo, (repo) => ({
    listChecklists: repo.listChecklists,
    createChecklist: (checklist: ChecklistWrite) => repo.createChecklist(checklist).pipe(Effect.tap(onChange)),
    updateChecklist: (id: string, checklist: ChecklistWrite) =>
      repo.updateChecklist(id, checklist).pipe(Effect.tap(onChange)),
    deleteChecklist: (id: string) => repo.deleteChecklist(id).pipe(Effect.tap(onChange)),
    getChecklistWeek: repo.getChecklistWeek,
    toggleCheck: (id: string, check: ToggleCheckWrite) => repo.toggleCheck(id, check).pipe(Effect.tap(onChange)),
  }))

export const checklistRpcHandlersLayer = (onChange: OnChecklistChange = () => Effect.void) =>
  ChecklistRpcGroup.toLayer(
    Effect.map(makeChecklistOperations(onChange), (operations) => ({
      'checklists.list': operations.listChecklists,
      'checklists.create': operations.createChecklist,
      'checklists.update': ({ id, checklist }) => operations.updateChecklist(id, checklist),
      'checklists.delete': ({ id }) => operations.deleteChecklist(id),
      'checklists.getWeek': ({ id, weekStartIso }) => operations.getChecklistWeek(id, { weekStartIso }),
      'checklists.toggleCheck': ({ id, ...check }) => operations.toggleCheck(id, check),
    }))
  )

export const checklistHandlersWithChange =
  (onChange: OnChecklistChange) =>
  <const ApiId extends string>(
    api: Pick<HttpApi.HttpApi<ApiId, typeof ChecklistApiGroup>, 'identifier' | 'groups' | 'annotations'>
  ) => {
    const checklistApi = HttpApi.make(api.identifier).add(api.groups.checklists).annotateMerge(api.annotations)
    return HttpApiBuilder.group(checklistApi, 'checklists', (handlers) =>
      Effect.map(makeChecklistOperations(onChange), (operations) =>
        handlers
          .handle('listChecklists', operations.listChecklists)
          .handle('createChecklist', ({ payload }) => operations.createChecklist(payload))
          .handle('updateChecklist', ({ params, payload }) => operations.updateChecklist(params.id, payload))
          .handle('deleteChecklist', ({ params }) => operations.deleteChecklist(params.id))
          .handle('getChecklistWeek', ({ params, query }) => operations.getChecklistWeek(params.id, query))
          .handle('toggleCheck', ({ params, payload }) => operations.toggleCheck(params.id, payload))
      )
    )
  }

export const checklistHandlers = checklistHandlersWithChange(() => Effect.void)
