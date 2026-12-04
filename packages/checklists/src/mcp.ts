import * as McpServer from 'effect/ai/McpServer'
import * as Tool from 'effect/ai/Tool'
import * as Toolkit from 'effect/ai/Toolkit'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'

import { ChecklistNotFoundError, ChecklistRepoError, ChecklistValidationError } from './errors.js'
import { ChecklistRepo } from './repo.js'
import {
  Checklist,
  ChecklistCheck,
  ChecklistIdParams,
  ChecklistWeekQuery,
  ChecklistWeekResponse,
  ChecklistWrite,
  ListChecklistsResponse,
  ToggleCheckWrite,
} from './schema.js'

const checkFailure = Schema.Union([ChecklistNotFoundError, ChecklistRepoError, ChecklistValidationError])

export const ChecklistToolkit = Toolkit.make(
  Tool.make('list_checklists', {
    description: 'List recurring checklists with their ordered items.',
    success: ListChecklistsResponse,
    failure: ChecklistRepoError,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true),
  Tool.make('get_checklist_week', {
    description: 'Get saved checks from Monday through Sunday for a checklist. weekStartIso must be a Monday.',
    parameters: Schema.Struct({ id: ChecklistIdParams.fields.id, ...ChecklistWeekQuery.fields }),
    success: ChecklistWeekResponse,
    failure: checkFailure,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Strict, true),
  Tool.make('toggle_checklist_check', {
    description: 'Set an item to checked or unchecked on a YYYY-MM-DD date.',
    parameters: Schema.Struct({ id: ChecklistIdParams.fields.id, ...ToggleCheckWrite.fields }),
    success: ChecklistCheck,
    failure: checkFailure,
  })
    .annotate(Tool.Strict, true)
    .annotate(Tool.Destructive, false),
  Tool.make('create_checklist', {
    description: 'Create a recurring checklist. Supply item labels in display order.',
    parameters: ChecklistWrite,
    success: Checklist,
    failure: Schema.Union([ChecklistRepoError, ChecklistValidationError]),
  })
    .annotate(Tool.Strict, true)
    .annotate(Tool.Destructive, false)
)

export const checklistMcpTools = ({ onChange = () => Effect.void }: { onChange?: () => Effect.Effect<void> } = {}) => {
  const handlers = ChecklistToolkit.toLayer(
    Effect.map(ChecklistRepo, (repo) => ({
      list_checklists: repo.listChecklists,
      get_checklist_week: ({ id, weekStartIso }) => repo.getChecklistWeek(id, { weekStartIso }),
      toggle_checklist_check: ({ id, ...check }) => repo.toggleCheck(id, check).pipe(Effect.tap(onChange)),
      create_checklist: (write) => repo.createChecklist(write).pipe(Effect.tap(onChange)),
    }))
  )
  return McpServer.toolkit(ChecklistToolkit).pipe(Layer.provide(handlers))
}
