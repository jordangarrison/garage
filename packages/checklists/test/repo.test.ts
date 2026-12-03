import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as TestClock from 'effect/testing/TestClock'

import { ChecklistNotFoundError, ChecklistRepo, ChecklistValidationError, seedDemoChecklists } from '../src/index.js'
import { checklist, repoLayer } from './fixtures.js'

const week = { weekStartIso: '2024-02-26' }

it.effect('creates, lists, updates, and deletes a checklist with ordered items', () =>
  Effect.gen(function* () {
    const repo = yield* ChecklistRepo
    const before = yield* repo.listChecklists()
    assert.deepStrictEqual(before, [])
    yield* TestClock.setTime(100)
    const created = yield* repo.createChecklist(checklist)
    const listed = yield* repo.listChecklists()
    assert.deepStrictEqual(listed, [created])
    assert.strictEqual(created.createdAtMs, 100)
    assert.strictEqual(created.updatedAtMs, 100)
    assert.deepStrictEqual(
      Arr.map(created.items, ({ label }) => label),
      checklist.items
    )

    const retained = yield* Effect.fromNullishOr(created.items[0])
    const removed = yield* Effect.fromNullishOr(created.items[1])
    const dateIso = '2024-02-29'
    const saved = yield* repo.toggleCheck(created.id, { itemId: retained.id, dateIso, checked: true })
    yield* repo.toggleCheck(created.id, { itemId: removed.id, dateIso, checked: true })

    yield* TestClock.setTime(200)
    const changed = yield* repo.updateChecklist(created.id, {
      ...checklist,
      title: 'Evening Tasks',
      pinnedToBoard: true,
      items: ['Set out a notebook', retained.label],
    })
    assert.strictEqual(changed.createdAtMs, created.createdAtMs)
    assert.strictEqual(changed.updatedAtMs, 200)
    assert.deepStrictEqual(changed.items[1], { ...retained, sortOrder: 1 })
    const updated = yield* repo.listChecklists()
    assert.deepStrictEqual(updated, [changed])
    const current = yield* repo.getChecklistWeek(created.id, week)
    assert.deepStrictEqual(current.checks, [saved])

    yield* repo.deleteChecklist(created.id)
    const after = yield* repo.listChecklists()
    const missingWeek = yield* Effect.flip(repo.getChecklistWeek(created.id, week))
    const missingChecklist = yield* Effect.flip(repo.deleteChecklist(created.id))
    assert.deepStrictEqual(after, [])
    assert.instanceOf(missingWeek, ChecklistNotFoundError)
    assert.instanceOf(missingChecklist, ChecklistNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('returns only the Monday through Sunday checks and stores explicit unchecked values', () =>
  Effect.gen(function* () {
    const repo = yield* ChecklistRepo
    const created = yield* repo.createChecklist(checklist)
    const item = yield* Effect.fromNullishOr(created.items[0])
    const itemId = item.id
    const other = yield* repo.createChecklist(checklist)
    const otherItem = yield* Effect.fromNullishOr(other.items[0])

    yield* repo.toggleCheck(other.id, { itemId: otherItem.id, dateIso: week.weekStartIso, checked: true })
    yield* repo.toggleCheck(created.id, { itemId, dateIso: '2024-02-25', checked: true })
    yield* repo.toggleCheck(created.id, { itemId, dateIso: '2024-03-04', checked: true })

    yield* repo.toggleCheck(created.id, { itemId, dateIso: week.weekStartIso, checked: true })
    yield* TestClock.setTime(200)
    const monday = yield* repo.toggleCheck(created.id, { itemId, dateIso: week.weekStartIso, checked: false })
    const sunday = yield* repo.toggleCheck(created.id, { itemId, dateIso: '2024-03-03', checked: true })

    assert.strictEqual(monday.updatedAtMs, 200)
    assert.isFalse(monday.checked)
    const loaded = yield* repo.getChecklistWeek(created.id, week)
    assert.deepStrictEqual(loaded, { checklistId: created.id, ...week, checks: [monday, sunday] })

    const wrongChecklist = yield* Effect.flip(
      repo.toggleCheck(created.id, { itemId: otherItem.id, dateIso: week.weekStartIso, checked: true })
    )
    assert.instanceOf(wrongChecklist, ChecklistNotFoundError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('rejects invalid dates, non-Monday weeks, and empty item labels', () =>
  Effect.gen(function* () {
    const repo = yield* ChecklistRepo
    const created = yield* repo.createChecklist(checklist)
    const item = yield* Effect.fromNullishOr(created.items[0])
    const invalidDate = yield* Effect.flip(
      repo.toggleCheck(created.id, { itemId: item.id, dateIso: '2023-02-29', checked: true })
    )
    const invalidWeek = yield* Effect.flip(repo.getChecklistWeek(created.id, { weekStartIso: '2024-02-27' }))
    const invalidChecklist = yield* Effect.flip(repo.createChecklist({ ...checklist, items: [''] }))
    assert.instanceOf(invalidDate, ChecklistValidationError)
    assert.instanceOf(invalidWeek, ChecklistValidationError)
    assert.instanceOf(invalidChecklist, ChecklistValidationError)
  }).pipe(Effect.provide(repoLayer))
)

it.effect('seeds demo data without duplicating or overwriting it', () =>
  Effect.gen(function* () {
    const repo = yield* ChecklistRepo
    yield* seedDemoChecklists()
    const list = yield* repo.listChecklists()
    assert.lengthOf(list, 1)
    const demo = yield* Effect.fromNullishOr(list[0])
    assert.strictEqual(demo.title, 'Morning Routine')
    assert.deepStrictEqual(
      Arr.map(demo.items, ({ label }) => label),
      ['Make bed', 'Brush teeth', 'Pack backpack']
    )

    const item = yield* Effect.fromNullishOr(demo.items[0])
    const check = yield* repo.toggleCheck(demo.id, { itemId: item.id, dateIso: week.weekStartIso, checked: true })
    const changed = yield* repo.updateChecklist(demo.id, { ...checklist, items: [item.label] })
    yield* seedDemoChecklists()
    const reseeded = yield* repo.listChecklists()
    assert.deepStrictEqual(reseeded, [changed])
    const current = yield* repo.getChecklistWeek(demo.id, week)
    assert.deepStrictEqual(current.checks, [check])
  }).pipe(Effect.provide(repoLayer))
)
