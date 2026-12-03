import * as Effect from 'effect/Effect'

import { ChecklistRepo } from './repo.js'
import { ChecklistRpcGroup } from './rpc.js'

export const checklistRpcHandlersLayer = (onChange: () => Effect.Effect<void>) =>
  ChecklistRpcGroup.toLayer(
    Effect.map(ChecklistRepo, (repo) => ({
      'checklists.list': repo.listChecklists,
      'checklists.create': (checklist) => repo.createChecklist(checklist).pipe(Effect.tap(onChange)),
      'checklists.update': ({ id, checklist }) => repo.updateChecklist(id, checklist).pipe(Effect.tap(onChange)),
      'checklists.delete': ({ id }) => repo.deleteChecklist(id).pipe(Effect.tap(onChange)),
      'checklists.getWeek': ({ id, weekStartIso }) => repo.getChecklistWeek(id, { weekStartIso }),
      'checklists.toggleCheck': ({ id, ...check }) => repo.toggleCheck(id, check).pipe(Effect.tap(onChange)),
    }))
  )
