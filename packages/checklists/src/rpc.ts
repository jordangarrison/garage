import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

import { ChecklistNotFoundError, ChecklistRepoError, ChecklistValidationError } from './errors.js'
import {
  Checklist,
  ChecklistCheck,
  ChecklistIdParams,
  ChecklistWeekResponse,
  ChecklistWrite,
  DateIso,
  ListChecklistsResponse,
  ToggleCheckWrite,
} from './schema.js'

const editErrors = Schema.Union([ChecklistNotFoundError, ChecklistRepoError, ChecklistValidationError])

export const ChecklistRpcGroup = RpcGroup.make(
  Rpc.make('checklists.list', { success: ListChecklistsResponse, error: ChecklistRepoError }),
  Rpc.make('checklists.create', {
    payload: ChecklistWrite,
    success: Checklist,
    error: Schema.Union([ChecklistRepoError, ChecklistValidationError]),
  }),
  Rpc.make('checklists.update', {
    payload: Schema.Struct({ id: ChecklistIdParams.fields.id, checklist: ChecklistWrite }),
    success: Checklist,
    error: editErrors,
  }),
  Rpc.make('checklists.delete', {
    payload: ChecklistIdParams,
    success: Schema.Void,
    error: Schema.Union([ChecklistNotFoundError, ChecklistRepoError]),
  }),
  Rpc.make('checklists.getWeek', {
    payload: Schema.Struct({ id: ChecklistIdParams.fields.id, weekStartIso: DateIso }),
    success: ChecklistWeekResponse,
    error: editErrors,
  }),
  Rpc.make('checklists.toggleCheck', {
    payload: Schema.Struct({ id: ChecklistIdParams.fields.id, ...ToggleCheckWrite.fields }),
    success: ChecklistCheck,
    error: editErrors,
  })
)
