import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'

import {
  demoPlannerSnapshot,
  PlannerDocBlock,
  PlannerNotFoundError,
  PlannerRepo,
  PlannerSnapshot,
  PlannerValidationError,
  seedDemoPlanner,
  spendSeries,
  upcomingPieces,
} from '../src/index.js'

const repoLayer = PlannerRepo.layer.pipe(
  Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto])
)

it.effect('seeds all source data in display order and only seeds once', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    const empty = yield* repo.getSnapshot()
    assert.deepStrictEqual(empty.projects, [])
    assert.deepStrictEqual(empty.calendarEvents, [])
    yield* seedDemoPlanner()
    yield* seedDemoPlanner()
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot, demoPlannerSnapshot)
    const codec = Schema.fromJsonString(PlannerSnapshot)
    const encoded = yield* Schema.encodeEffect(codec)(snapshot)
    const decoded = yield* Schema.decodeEffect(codec)(encoded)
    assert.deepStrictEqual(decoded, snapshot)
    assert.deepStrictEqual(
      Arr.map(snapshot.projects, (project) => [project.id, project.name, project.pieces.length]),
      [
        ['garden', 'Front garden', 5],
        ['leaves', 'Backyard leaves', 4],
        ['car', 'New car', 6],
        ['vacation', 'Vacation', 6],
      ]
    )
    assert.deepStrictEqual(
      Arr.map(snapshot.docs, (doc) => doc.id),
      ['d5', 'd3', 'd1', 'd2', 'd4', 'd7']
    )
    assert.deepStrictEqual(
      Arr.map(snapshot.pockets, (pocket) => pocket.duration),
      ['1–2 hrs', 'Half day', 'Open']
    )
    assert.deepStrictEqual(
      Arr.map(upcomingPieces(snapshot.projects), ({ piece }) => piece.id),
      ['g2', 'c1', 'v1', 'g3', 'g4']
    )
    assert.deepStrictEqual(
      [snapshot.money.cashOnHand, snapshot.money.avgMonthlyFlow, snapshot.money.committedSpend],
      [48_200, 3400, 2760]
    )
    assert.deepStrictEqual(
      Arr.map(spendSeries(snapshot.money), (month) => month.amount),
      [1240, 980, 1530, 34_690, 540, 380, 300, 260]
    )
  }).pipe(Effect.provide(repoLayer))
)

it.effect('toggles an ordered task without changing its piece or resetting on seed', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const checked = yield* repo.toggleTask({ taskId: 'g2c' })
    assert.deepStrictEqual(checked, { taskId: 'g2c', done: true })
    yield* seedDemoPlanner()
    const snapshot = yield* repo.getSnapshot()
    const piece = yield* Effect.fromNullishOr(snapshot.projects[0]?.pieces[1])
    assert.strictEqual(piece.status, 'in-progress')
    assert.deepStrictEqual(
      Arr.map(piece.tasks, (task) => [task.id, task.done]),
      [
        ['g2a', true],
        ['g2b', true],
        ['g2c', true],
        ['g2d', false],
      ]
    )
    const unchecked = yield* repo.toggleTask({ taskId: 'g2c' })
    const missing = yield* Effect.flip(repo.toggleTask({ taskId: 'missing' }))
    assert.deepStrictEqual(unchecked, { taskId: 'g2c', done: false })
    assert.instanceOf(missing, PlannerNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('captures a ready piece in an explicit project or the first project', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const piece = yield* repo.quickCapture({
      title: ' Compare warranties ',
      projectId: 'car',
      effort: 'day',
      cost: 0,
      gate: 'after test drives',
      schedule: 'Friday',
    })
    assert.deepStrictEqual(piece, {
      id: piece.id,
      title: 'Compare warranties',
      projectId: 'car',
      effort: 'day',
      cost: 0,
      gate: 'after test drives',
      schedule: 'Friday',
      status: 'ready',
      tasks: [],
      docIds: [],
    })
    const first = yield* repo.quickCapture({ title: 'Check plant labels' })
    assert.strictEqual(first.projectId, 'garden')
    assert.strictEqual(first.effort, 'small')
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot.projects[2]?.pieces[6], piece)
    assert.deepStrictEqual(snapshot.projects[0]?.pieces[5], first)
    const empty = yield* Effect.flip(repo.quickCapture({ title: '  ' }))
    const missing = yield* Effect.flip(repo.quickCapture({ title: 'Test', projectId: 'missing' }))
    const after = yield* repo.getSnapshot()
    assert.instanceOf(empty, PlannerValidationError)
    assert.instanceOf(missing, PlannerNotFoundError)
    assert.deepStrictEqual(after, snapshot)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('creates one Inbox on empty capture and skips demo data once a project exists', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    const first = yield* repo.quickCapture({ title: 'First' })
    const second = yield* repo.quickCapture({ title: 'Second' })
    yield* seedDemoPlanner()
    const snapshot = yield* repo.getSnapshot()
    assert.lengthOf(snapshot.projects, 1)
    assert.strictEqual(snapshot.projects[0]?.shape, 'Inbox')
    assert.deepStrictEqual(snapshot.projects[0]?.pieces, [first, second])
    assert.deepStrictEqual(snapshot.docs, [])
  }).pipe(Effect.provide(repoLayer))
)

it.effect('persists the leverage selection without altering spend projections', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const selection = yield* repo.setLeverage({ spread: true })
    assert.deepStrictEqual(selection, { leverageSpread: true })
    yield* seedDemoPlanner()
    const { money } = yield* repo.getSnapshot()
    assert.deepStrictEqual(money, { ...demoPlannerSnapshot.money, leverageSpread: true })
    assert.deepStrictEqual(
      Arr.map(spendSeries(money), (month) => month.amount),
      [1240, 980, 1530, 1280, 1130, 970, 890, 850]
    )
    yield* repo.setLeverage({ spread: false })
    const snapshot = yield* repo.getSnapshot()
    assert.isFalse(snapshot.money.leverageSpread)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('copies project metadata, ordered pieces and task states without sharing mutable rows', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const before = yield* repo.getSnapshot()
    const source = yield* Effect.fromNullishOr(before.projects[0])
    const copy = yield* repo.duplicateProject({ projectId: source.id })
    assert.strictEqual(copy.name, 'Front garden (copy)')
    assert.notStrictEqual(copy.id, source.id)
    assert.strictEqual(copy.totalBudget, source.totalBudget)
    assert.lengthOf(copy.pieces, source.pieces.length)
    for (const [original, cloned] of Arr.zip(source.pieces, copy.pieces)) {
      assert.notStrictEqual(original.id, cloned.id)
      assert.strictEqual(cloned.projectId, copy.id)
      assert.deepStrictEqual(cloned.docIds, original.docIds)
      assert.strictEqual(cloned.title, original.title)
      assert.lengthOf(cloned.tasks, original.tasks.length)
      for (const [task, clonedTask] of Arr.zip(original.tasks, cloned.tasks)) {
        assert.notStrictEqual(task.id, clonedTask.id)
        assert.deepStrictEqual(clonedTask, { ...task, id: clonedTask.id, pieceId: cloned.id })
      }
    }
    const firstTask = yield* Effect.fromNullishOr(copy.pieces[0]?.tasks[0])
    yield* repo.toggleTask({ taskId: firstTask.id })
    const named = yield* repo.duplicateProject({ projectId: 'car', name: ' Second car ' })
    assert.strictEqual(named.name, 'Second car')
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot.projects[0], source)
    assert.isFalse(snapshot.projects[4]?.pieces[0]?.tasks[0]?.done)
    assert.deepStrictEqual(snapshot.projects[5], named)
    assert.deepStrictEqual(snapshot.docs, demoPlannerSnapshot.docs)
    const missing = yield* Effect.flip(repo.duplicateProject({ projectId: 'missing' }))
    assert.instanceOf(missing, PlannerNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('appends, edits and deletes tasks without reordering the other tasks', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const deletedMiddle = yield* repo.deleteTask({ taskId: 'g2b' })
    assert.deepStrictEqual(deletedMiddle, { taskId: 'g2b' })
    const task = yield* repo.addTask({ pieceId: 'g2', label: 'Check the soil' })
    assert.deepStrictEqual(task, { id: task.id, pieceId: 'g2', label: 'Check the soil', done: false, sortOrder: 4 })
    const checked = yield* repo.updateTask({ taskId: task.id, done: true })
    assert.deepStrictEqual(checked, { ...task, done: true })
    const renamed = yield* repo.updateTask({ taskId: task.id, label: 'Water the soil' })
    assert.deepStrictEqual(renamed, { ...checked, label: 'Water the soil' })
    const unchecked = yield* repo.updateTask({ taskId: task.id, done: false })
    assert.deepStrictEqual(unchecked, { ...renamed, done: false })
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot.projects[0]?.pieces[1]?.tasks.at(-1), unchecked)
    const deleted = yield* repo.deleteTask({ taskId: task.id })
    assert.deepStrictEqual(deleted, { taskId: task.id })
    const after = yield* repo.getSnapshot()
    const piece = yield* Effect.fromNullishOr(after.projects[0]?.pieces[1])
    assert.deepStrictEqual(
      Arr.map(piece.tasks, ({ id, sortOrder }) => [id, sortOrder]),
      [
        ['g2a', 0],
        ['g2c', 2],
        ['g2d', 3],
      ]
    )
    assert.strictEqual(piece.status, 'in-progress')
    const updateMissing = yield* Effect.flip(repo.updateTask({ taskId: task.id }))
    const deleteMissing = yield* Effect.flip(repo.deleteTask({ taskId: task.id }))
    const missingPiece = yield* Effect.flip(repo.addTask({ pieceId: 'missing', label: 'Task' }))
    const blankLabel = yield* Effect.flip(repo.addTask({ pieceId: 'g2', label: '  ' }))
    assert.instanceOf(updateMissing, PlannerNotFoundError)
    assert.instanceOf(deleteMissing, PlannerNotFoundError)
    assert.instanceOf(missingPiece, PlannerNotFoundError)
    assert.instanceOf(blankLabel, PlannerValidationError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('patches piece details without changing the recorded project budget or spend', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const before = yield* repo.getSnapshot()
    const project = yield* Effect.fromNullishOr(before.projects[0])
    const original = yield* Effect.fromNullishOr(project.pieces[3])
    assert.isDefined(original.gate)
    const updated = yield* repo.updatePiece({
      pieceId: original.id,
      title: 'Walkway plants',
      status: 'done',
      effort: 'small',
      cost: 0,
      costNote: 'Donated plants',
      gate: null,
      schedule: 'Friday',
      summary: 'Use the spare bulbs',
    })
    assert.notProperty(updated, 'gate')
    assert.include(updated, {
      title: 'Walkway plants',
      status: 'done',
      effort: 'small',
      cost: 0,
      costNote: 'Donated plants',
      schedule: 'Friday',
      summary: 'Use the spare bulbs',
    })
    const after = yield* repo.getSnapshot()
    assert.deepStrictEqual(after.projects[0]?.pieces[3], updated)
    assert.strictEqual(after.projects[0]?.totalBudget, project.totalBudget)
    assert.strictEqual(after.projects[0]?.spent, project.spent)
    assert.deepStrictEqual(after.money, before.money)
    const cleared = yield* repo.updatePiece({ pieceId: original.id, cost: null, costNote: null, summary: null })
    assert.notProperty(cleared, 'cost')
    assert.notProperty(cleared, 'costNote')
    assert.notProperty(cleared, 'summary')
    assert.strictEqual(cleared.schedule, updated.schedule)
    const missing = yield* Effect.flip(repo.updatePiece({ pieceId: 'missing' }))
    assert.instanceOf(missing, PlannerNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('creates and patches a document, then deletes it', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    const doc = yield* repo.createDoc({ title: 'Watering plan', projectId: 'garden' })
    assert.deepStrictEqual(doc, {
      id: doc.id,
      title: 'Watering plan',
      projectId: 'garden',
      kind: 'Note',
      body: '',
      bullets: [],
      blocks: [],
      updated: 'Just now',
    })
    const updated = yield* repo.updateDoc({
      docId: doc.id,
      title: 'Weekly watering plan',
      kind: 'Plan',
      body: 'Water in the morning',
      bullets: ['Check the forecast'],
    })
    assert.deepStrictEqual(updated, {
      ...doc,
      title: 'Weekly watering plan',
      kind: 'Plan',
      body: 'Water in the morning',
      bullets: ['Check the forecast'],
    })
    const moved = yield* repo.updateDoc({ docId: doc.id, projectId: 'leaves' })
    assert.deepStrictEqual(moved, { ...updated, projectId: 'leaves' })
    const standalone = yield* repo.updateDoc({ docId: doc.id, projectId: null })
    assert.notProperty(standalone, 'projectId')
    const moveToMissing = yield* Effect.flip(repo.updateDoc({ docId: doc.id, projectId: 'missing' }))
    const createInMissing = yield* Effect.flip(repo.createDoc({ title: 'Watering plan', projectId: 'missing' }))
    assert.instanceOf(moveToMissing, PlannerNotFoundError)
    assert.instanceOf(createInMissing, PlannerNotFoundError)
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot.docs.at(-1), standalone)
    const deleted = yield* repo.deleteDoc({ docId: doc.id })
    assert.deepStrictEqual(deleted, { docId: doc.id })
    const after = yield* repo.getSnapshot()
    assert.deepStrictEqual(after.docs, demoPlannerSnapshot.docs)
    const updateMissing = yield* Effect.flip(repo.updateDoc({ docId: doc.id }))
    const deleteMissing = yield* Effect.flip(repo.deleteDoc({ docId: doc.id }))
    assert.instanceOf(updateMissing, PlannerNotFoundError)
    assert.instanceOf(deleteMissing, PlannerNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('removes shared piece links when deleting a document', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    yield* seedDemoPlanner()
    yield* repo.duplicateProject({ projectId: 'garden' })
    yield* repo.deleteDoc({ docId: 'd1' })
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot.projects[0]?.pieces[0]?.docIds, [])
    assert.deepStrictEqual(snapshot.projects[4]?.pieces[0]?.docIds, [])
    assert.deepStrictEqual(snapshot.projects[2]?.pieces[0]?.docIds, ['d3'])
    assert.deepStrictEqual(
      Arr.map(snapshot.docs, ({ id }) => id),
      ['d5', 'd3', 'd2', 'd4', 'd7']
    )
  }).pipe(Effect.provide(repoLayer))
)

it.effect('toggles only the selected document todo and persists the blocks', () =>
  Effect.gen(function* () {
    const repo = yield* PlannerRepo
    const doc = yield* repo.createDoc({ title: 'Watering plan' })
    const paragraph = PlannerDocBlock.cases.paragraph.make({ text: 'Water in the morning' })
    const selected = { id: 'check', label: 'Check the forecast', done: false }
    const other = { id: 'water', label: 'Water the plants', done: true }
    const todo = PlannerDocBlock.cases.todo.make({ items: [selected, other] })
    const updated = yield* repo.updateDoc({ docId: doc.id, blocks: [paragraph, todo] })
    assert.deepStrictEqual(updated.blocks, [paragraph, todo])
    const checked = yield* repo.toggleDocTodo({ docId: doc.id, itemId: selected.id })
    assert.deepStrictEqual(checked, {
      ...updated,
      blocks: [paragraph, { ...todo, items: [{ ...selected, done: true }, other] }],
    })
    const missingItem = yield* Effect.flip(repo.toggleDocTodo({ docId: doc.id, itemId: 'missing' }))
    assert.instanceOf(missingItem, PlannerNotFoundError)
    const snapshot = yield* repo.getSnapshot()
    assert.deepStrictEqual(snapshot.docs, [checked])
    const unchecked = yield* repo.toggleDocTodo({ docId: doc.id, itemId: selected.id })
    assert.deepStrictEqual(unchecked, updated)
    const missingDoc = yield* Effect.flip(repo.toggleDocTodo({ docId: 'missing', itemId: selected.id }))
    assert.instanceOf(missingDoc, PlannerNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)
