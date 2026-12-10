import { Command, Query } from '@effect/ui'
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
} from '@garage/planner'
import { SuiteSettings } from '@garage/theme/contracts'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as Schema from 'effect/Schema'

import { PlannerApiError } from './errors.js'
import { PlannerWebRpcGroup } from './rpc.js'

const apiError = (operation: string) => (cause: { readonly message: string }) =>
  PlannerApiError.make({ message: `Could not ${operation}: ${cause.message}` })

export class PlannerApi extends Context.Service<PlannerApi>()('@garage/planner-web/api/PlannerApi', {
  make: Effect.gen(function* () {
    const client = yield* RpcClient.make(PlannerWebRpcGroup, { flatten: true })
    return {
      snapshot: client('planner.getSnapshot', undefined).pipe(
        Effect.mapError(apiError('load Planner')),
        Effect.withSpan('plannerWeb.snapshot')
      ),
      suiteSettings: client('planner.suiteSettings', undefined).pipe(
        Effect.mapError(apiError('load Garage settings')),
        Effect.withSpan('plannerWeb.suiteSettings')
      ),
      toggleTask: (write: ToggleTaskWrite) =>
        client('planner.toggleTask', write).pipe(
          Effect.mapError(apiError('change the task')),
          Effect.withSpan('plannerWeb.toggleTask')
        ),
      capture: (write: QuickCaptureWrite) =>
        client('planner.quickCapture', write).pipe(
          Effect.mapError(apiError('capture the piece')),
          Effect.withSpan('plannerWeb.capture')
        ),
      setLeverage: (write: SetLeverageWrite) =>
        client('planner.setLeverage', write).pipe(
          Effect.mapError(apiError('change the leverage view')),
          Effect.withSpan('plannerWeb.setLeverage')
        ),
      duplicate: (write: DuplicateProjectWrite) =>
        client('planner.duplicateProject', write).pipe(
          Effect.mapError(apiError('duplicate the project')),
          Effect.withSpan('plannerWeb.duplicate')
        ),
      addTask: (write: AddTaskWrite) =>
        client('planner.addTask', write).pipe(
          Effect.mapError(apiError('add the task')),
          Effect.withSpan('plannerWeb.addTask')
        ),
      updateTask: (write: UpdateTaskWrite) =>
        client('planner.updateTask', write).pipe(
          Effect.mapError(apiError('edit the task')),
          Effect.withSpan('plannerWeb.updateTask')
        ),
      deleteTask: (write: DeleteTaskWrite) =>
        client('planner.deleteTask', write).pipe(
          Effect.mapError(apiError('delete the task')),
          Effect.withSpan('plannerWeb.deleteTask')
        ),
      updatePiece: (write: UpdatePieceWrite) =>
        client('planner.updatePiece', write).pipe(
          Effect.mapError(apiError('edit the piece')),
          Effect.withSpan('plannerWeb.updatePiece')
        ),
      createDoc: (write: CreateDocWrite) =>
        client('planner.createDoc', write).pipe(
          Effect.mapError(apiError('create the document')),
          Effect.withSpan('plannerWeb.createDoc')
        ),
      updateDoc: (write: UpdateDocWrite) =>
        client('planner.updateDoc', write).pipe(
          Effect.mapError(apiError('edit the document')),
          Effect.withSpan('plannerWeb.updateDoc')
        ),
      deleteDoc: (write: DeleteDocWrite) =>
        client('planner.deleteDoc', write).pipe(
          Effect.mapError(apiError('delete the document')),
          Effect.withSpan('plannerWeb.deleteDoc')
        ),
      toggleDocTodo: (write: ToggleDocTodoWrite) =>
        client('planner.toggleDocTodo', write).pipe(
          Effect.mapError(apiError('change the document checklist')),
          Effect.withSpan('plannerWeb.toggleDocTodo')
        ),
      subscribe: client('planner.subscribe', undefined),
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export const SnapshotTag = Query.Tag('planner/snapshot')

export class GetSnapshot extends Query.Service<GetSnapshot>()('planner/GetSnapshot', {
  args: {},
  success: PlannerSnapshot,
  error: PlannerApiError,
  staleTime: Duration.seconds(15),
  refetchInterval: Duration.minutes(1),
  tags: [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => () => api.snapshot))
}

export class GetSuiteSettings extends Query.Service<GetSuiteSettings>()('planner/GetSuiteSettings', {
  args: {},
  success: Schema.Option(SuiteSettings),
  error: PlannerApiError,
  staleTime: Duration.seconds(15),
  refetchInterval: Duration.minutes(1),
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => () => api.suiteSettings))
}

export class ToggleTask extends Command.Service<ToggleTask>()('planner/ToggleTask', {
  args: ToggleTaskWrite.fields,
  success: Schema.Struct({ ...ToggleTaskWrite.fields, done: Schema.Boolean }),
  error: PlannerApiError,
  mode: 'queue',
  group: ['taskId'],
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.toggleTask))
}

export class CapturePiece extends Command.Service<CapturePiece>()('planner/CapturePiece', {
  args: QuickCaptureWrite.fields,
  success: PlannerPiece,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.capture))
}

export class SetLeverage extends Command.Service<SetLeverage>()('planner/SetLeverage', {
  args: SetLeverageWrite.fields,
  success: Schema.Struct({ leverageSpread: Schema.Boolean }),
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.setLeverage))
}

export class DuplicateProject extends Command.Service<DuplicateProject>()('planner/DuplicateProject', {
  args: DuplicateProjectWrite.fields,
  success: PlannerProject,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.duplicate))
}

export class AddTask extends Command.Service<AddTask>()('planner/AddTask', {
  args: AddTaskWrite.fields,
  success: PlannerTask,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.addTask))
}

export class UpdateTask extends Command.Service<UpdateTask>()('planner/UpdateTask', {
  args: UpdateTaskWrite.fields,
  success: PlannerTask,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.updateTask))
}

export class DeleteTask extends Command.Service<DeleteTask>()('planner/DeleteTask', {
  args: DeleteTaskWrite.fields,
  success: DeleteTaskWrite,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.deleteTask))
}

export class UpdatePiece extends Command.Service<UpdatePiece>()('planner/UpdatePiece', {
  args: UpdatePieceWrite.fields,
  success: PlannerPiece,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.updatePiece))
}

export class CreateDoc extends Command.Service<CreateDoc>()('planner/CreateDoc', {
  args: CreateDocWrite.fields,
  success: PlannerDoc,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.createDoc))
}

export class UpdateDoc extends Command.Service<UpdateDoc>()('planner/UpdateDoc', {
  args: UpdateDocWrite.fields,
  success: PlannerDoc,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.updateDoc))
}

export class DeleteDoc extends Command.Service<DeleteDoc>()('planner/DeleteDoc', {
  args: DeleteDocWrite.fields,
  success: DeleteDocWrite,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.deleteDoc))
}

export class ToggleDocTodo extends Command.Service<ToggleDocTodo>()('planner/ToggleDocTodo', {
  args: ToggleDocTodoWrite.fields,
  success: PlannerDoc,
  error: PlannerApiError,
  mode: 'queue',
  invalidates: () => [SnapshotTag],
}) {
  static readonly layer = this.toLayer(Effect.map(PlannerApi, (api) => api.toggleDocTodo))
}
