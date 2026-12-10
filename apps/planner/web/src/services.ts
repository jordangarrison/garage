import * as Layer from 'effect/Layer'

import {
  AddTask,
  CapturePiece,
  CreateDoc,
  DeleteDoc,
  DeleteTask,
  DuplicateProject,
  GetSnapshot,
  GetSuiteSettings,
  SetLeverage,
  ToggleDocTodo,
  ToggleTask,
  UpdateDoc,
  UpdatePiece,
  UpdateTask,
} from './api.js'
import { InvalidateSnapshot } from './live-sync.js'

export const AppServicesLayer = Layer.mergeAll(
  GetSnapshot.layer,
  GetSuiteSettings.layer,
  CapturePiece.layer,
  DuplicateProject.layer,
  SetLeverage.layer,
  ToggleTask.layer,
  AddTask.layer,
  UpdateTask.layer,
  DeleteTask.layer,
  UpdatePiece.layer,
  CreateDoc.layer,
  UpdateDoc.layer,
  DeleteDoc.layer,
  ToggleDocTodo.layer,
  InvalidateSnapshot.layer
)
