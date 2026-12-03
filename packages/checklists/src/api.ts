import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint'
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup'

import { ChecklistNotFoundError, ChecklistRepoError, ChecklistValidationError } from './errors.js'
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

const writeErrors = [ChecklistRepoError, ChecklistValidationError]
const lookupErrors = [ChecklistNotFoundError, ChecklistRepoError]

export const ChecklistApiGroup = HttpApiGroup.make('checklists')
  .add(
    HttpApiEndpoint.get('listChecklists', '/', { success: ListChecklistsResponse, error: ChecklistRepoError }),
    HttpApiEndpoint.post('createChecklist', '/', {
      payload: ChecklistWrite,
      success: Checklist.annotate({ httpApiStatus: 201 }),
      error: writeErrors,
    }),
    HttpApiEndpoint.put('updateChecklist', '/:id', {
      params: ChecklistIdParams,
      payload: ChecklistWrite,
      success: Checklist,
      error: [ChecklistNotFoundError, ...writeErrors],
    }),
    HttpApiEndpoint.delete('deleteChecklist', '/:id', {
      params: ChecklistIdParams,
      error: lookupErrors,
    }),
    HttpApiEndpoint.get('getChecklistWeek', '/:id/week', {
      params: ChecklistIdParams,
      query: ChecklistWeekQuery,
      success: ChecklistWeekResponse,
      error: [...lookupErrors, ChecklistValidationError],
    }),
    HttpApiEndpoint.put('toggleCheck', '/:id/checks', {
      params: ChecklistIdParams,
      payload: ToggleCheckWrite,
      success: ChecklistCheck,
      error: [ChecklistNotFoundError, ...writeErrors],
    })
  )
  .prefix('/api/checklists')
