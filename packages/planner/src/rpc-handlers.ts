import * as Effect from 'effect/Effect'

import { PlannerRepo } from './repo.js'
import { PlannerRpcGroup } from './rpc.js'

export const plannerRpcHandlersLayer = (onChange: () => Effect.Effect<void>) =>
  PlannerRpcGroup.toLayer(
    Effect.map(PlannerRepo, (repo) => ({
      'planner.getSnapshot': repo.getSnapshot,
      'planner.toggleTask': (write) => repo.toggleTask(write).pipe(Effect.tap(onChange)),
      'planner.quickCapture': (write) => repo.quickCapture(write).pipe(Effect.tap(onChange)),
      'planner.setLeverage': (write) => repo.setLeverage(write).pipe(Effect.tap(onChange)),
      'planner.duplicateProject': (write) => repo.duplicateProject(write).pipe(Effect.tap(onChange)),
      'planner.addTask': (write) => repo.addTask(write).pipe(Effect.tap(onChange)),
      'planner.updateTask': (write) => repo.updateTask(write).pipe(Effect.tap(onChange)),
      'planner.deleteTask': (write) => repo.deleteTask(write).pipe(Effect.tap(onChange)),
      'planner.updatePiece': (write) => repo.updatePiece(write).pipe(Effect.tap(onChange)),
      'planner.createDoc': (write) => repo.createDoc(write).pipe(Effect.tap(onChange)),
      'planner.updateDoc': (write) => repo.updateDoc(write).pipe(Effect.tap(onChange)),
      'planner.deleteDoc': (write) => repo.deleteDoc(write).pipe(Effect.tap(onChange)),
      'planner.toggleDocTodo': (write) => repo.toggleDocTodo(write).pipe(Effect.tap(onChange)),
    }))
  )
