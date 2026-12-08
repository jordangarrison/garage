import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as Schema from 'effect/Schema'

import { PlannerNotFoundError, PlannerRepoError, PlannerValidationError } from './errors.js'
import {
  AddTaskWrite,
  CreateDocWrite,
  DeleteDocWrite,
  DeleteTaskWrite,
  DuplicateProjectWrite,
  PlannerDoc,
  PlannerPiece,
  PlannerProject,
  PlannerSnapshot,
  PlannerTask,
  QuickCaptureWrite,
  SetLeverageWrite,
  ToggleDocTodoWrite,
  ToggleTaskWrite,
  UpdateDocWrite,
  UpdatePieceWrite,
  UpdateTaskWrite,
} from './schema.js'

const lookupErrors = Schema.Union([PlannerNotFoundError, PlannerRepoError])
const writeErrors = Schema.Union([PlannerNotFoundError, PlannerRepoError, PlannerValidationError])

export const PlannerRpcGroup = RpcGroup.make(
  Rpc.make('planner.getSnapshot', { success: PlannerSnapshot, error: PlannerRepoError }),
  Rpc.make('planner.toggleTask', {
    payload: ToggleTaskWrite,
    success: Schema.Struct({ ...ToggleTaskWrite.fields, done: Schema.Boolean }),
    error: lookupErrors,
  }),
  Rpc.make('planner.quickCapture', { payload: QuickCaptureWrite, success: PlannerPiece, error: writeErrors }),
  Rpc.make('planner.setLeverage', {
    payload: SetLeverageWrite,
    success: Schema.Struct({ leverageSpread: Schema.Boolean }),
    error: PlannerRepoError,
  }),
  Rpc.make('planner.duplicateProject', { payload: DuplicateProjectWrite, success: PlannerProject, error: writeErrors }),
  Rpc.make('planner.addTask', { payload: AddTaskWrite, success: PlannerTask, error: writeErrors }),
  Rpc.make('planner.updateTask', { payload: UpdateTaskWrite, success: PlannerTask, error: writeErrors }),
  Rpc.make('planner.deleteTask', { payload: DeleteTaskWrite, success: DeleteTaskWrite, error: lookupErrors }),
  Rpc.make('planner.updatePiece', { payload: UpdatePieceWrite, success: PlannerPiece, error: writeErrors }),
  Rpc.make('planner.createDoc', { payload: CreateDocWrite, success: PlannerDoc, error: writeErrors }),
  Rpc.make('planner.updateDoc', { payload: UpdateDocWrite, success: PlannerDoc, error: writeErrors }),
  Rpc.make('planner.deleteDoc', { payload: DeleteDocWrite, success: DeleteDocWrite, error: lookupErrors }),
  Rpc.make('planner.toggleDocTodo', { payload: ToggleDocTodoWrite, success: PlannerDoc, error: lookupErrors })
)
