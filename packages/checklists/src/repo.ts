import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as MutableHashMap from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as SqlClient from 'effect/sql/SqlClient'

import { ChecklistNotFoundError, ChecklistRepoError, ChecklistValidationError } from './errors.js'
import {
  Checklist,
  ChecklistCheck,
  ChecklistItem,
  ChecklistWeekQuery,
  ChecklistWrite,
  ToggleCheckWrite,
} from './schema.js'

const Checkbox = Schema.Literals([0, 1])
const ItemRows = Schema.Array(ChecklistItem)
const CreationRows = Schema.Array(Schema.Struct({ createdAtMs: Checklist.fields.createdAtMs }))
const ChecklistRows = Schema.Array(
  Checklist.mapFields((fields) => ({
    ...fields,
    pinnedToBoard: Checkbox,
    items: Schema.fromJsonString(fields.items),
  }))
)
const CheckRows = Schema.Array(ChecklistCheck.mapFields((fields) => ({ ...fields, checked: Checkbox })))

const storageError = (operation: string) => ChecklistRepoError.make({ message: `Could not ${operation}` })
const invalid = (message: string) => ChecklistValidationError.make({ message })
const notFound = () => ChecklistNotFoundError.make({ message: 'Checklist not found' })

const demoChecklist = {
  title: 'Morning Routine',
  subtitle: 'Weekday habits',
  schedule: 'weekdays',
  pinnedToBoard: true,
  items: ['Make bed', 'Brush teeth', 'Pack backpack'],
} satisfies ChecklistWrite

export class ChecklistRepo extends Context.Service<ChecklistRepo>()('@garage/checklists/repo/ChecklistRepo', {
  make: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const random = yield* SecureRandom.SecureRandom

    yield* sql`PRAGMA foreign_keys = ON`.pipe(Effect.mapError(() => storageError('enable checklist foreign keys')))
    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`CREATE TABLE IF NOT EXISTS checklists (
            id TEXT PRIMARY KEY NOT NULL,
            title TEXT NOT NULL,
            subtitle TEXT NOT NULL,
            schedule TEXT NOT NULL CHECK (schedule IN ('weekdays', 'daily')),
            pinnedToBoard INTEGER NOT NULL CHECK (pinnedToBoard IN (0, 1)),
            createdAtMs INTEGER NOT NULL,
            updatedAtMs INTEGER NOT NULL
          )`
          yield* sql`CREATE TABLE IF NOT EXISTS checklist_items (
            checklistId TEXT NOT NULL REFERENCES checklists (id) ON DELETE CASCADE,
            id TEXT NOT NULL,
            label TEXT NOT NULL,
            sortOrder INTEGER NOT NULL CHECK (sortOrder >= 0),
            PRIMARY KEY (checklistId, id)
          )`
          yield* sql`CREATE TABLE IF NOT EXISTS checklist_checks (
            checklistId TEXT NOT NULL,
            itemId TEXT NOT NULL,
            dateIso TEXT NOT NULL,
            checked INTEGER NOT NULL CHECK (checked IN (0, 1)),
            updatedAtMs INTEGER NOT NULL,
            PRIMARY KEY (checklistId, dateIso, itemId),
            FOREIGN KEY (checklistId, itemId) REFERENCES checklist_items (checklistId, id) ON DELETE CASCADE
          )`
          yield* sql`CREATE INDEX IF NOT EXISTS checklist_checks_item ON checklist_checks (checklistId, itemId)`
        })
      )
      .pipe(Effect.mapError(() => storageError('migrate checklist tables')))

    const listChecklists = Effect.fn('checklists.repo.listChecklists')(function* () {
      const rows =
        yield* sql`SELECT c.id, c.title, c.subtitle, c.schedule, c.pinnedToBoard, c.createdAtMs, c.updatedAtMs,
        (SELECT json_group_array(json_object('id', i.id, 'label', i.label, 'sortOrder', i.sortOrder) ORDER BY i.sortOrder)
          FROM checklist_items i WHERE i.checklistId = c.id) AS items
        FROM checklists c ORDER BY c.createdAtMs, c.id`.pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(ChecklistRows)),
          Effect.mapError(() => storageError('list checklists'))
        )
      return Arr.map(rows, (row) => ({ ...row, pinnedToBoard: row.pinnedToBoard === 1 }))
    })

    const saveItems = Effect.fn('checklists.repo.saveItems')(function* (
      checklistId: string,
      labels: ReadonlyArray<string>,
      previous: ReadonlyArray<ChecklistItem>
    ) {
      const byLabel = MutableHashMap.empty<string, Array<ChecklistItem>>()
      for (const item of previous) {
        const matches = MutableHashMap.get(byLabel, item.label)
        if (Option.isSome(matches)) {
          matches.value.push(item)
        } else {
          MutableHashMap.set(byLabel, item.label, [item])
        }
      }
      const items = yield* Effect.forEach(
        labels,
        (label, sortOrder) =>
          Effect.gen(function* () {
            const existing = Option.getOrUndefined(MutableHashMap.get(byLabel, label))?.shift()
            const id = existing === undefined ? yield* random.uuidV4() : existing.id
            yield* sql`INSERT INTO checklist_items (checklistId, id, label, sortOrder)
              VALUES (${checklistId}, ${id}, ${label}, ${sortOrder})
              ON CONFLICT (checklistId, id) DO UPDATE SET sortOrder = excluded.sortOrder`
            return { id, label, sortOrder }
          }),
        { concurrency: 1 }
      )
      const removedItems = byLabel.pipe(MutableHashMap.values, Arr.fromIterable, Arr.flatten)
      yield* Effect.forEach(
        removedItems,
        (item) => sql`DELETE FROM checklist_items WHERE checklistId = ${checklistId} AND id = ${item.id}`,
        { concurrency: 1, discard: true }
      )
      return items
    })

    const insertChecklist = Effect.fn('checklists.repo.insertChecklist')(function* (id: string, write: ChecklistWrite) {
      const { items: labels, ...fields } = write
      const now = yield* Clock.currentTimeMillis
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [inserted] =
              yield* sql`INSERT INTO checklists (id, title, subtitle, schedule, pinnedToBoard, createdAtMs, updatedAtMs)
              VALUES (${id}, ${fields.title}, ${fields.subtitle}, ${fields.schedule}, ${fields.pinnedToBoard ? 1 : 0}, ${now}, ${now})
              ON CONFLICT (id) DO NOTHING RETURNING id`
            if (inserted === undefined) {
              return undefined
            }
            const items = yield* saveItems(id, labels, [])
            return { ...fields, id, items, createdAtMs: now, updatedAtMs: now }
          })
        )
        .pipe(Effect.mapError(() => storageError('create checklist')))
    })

    const createChecklist = Effect.fn('checklists.repo.createChecklist')(function* (input: ChecklistWrite) {
      const write = yield* Schema.decodeEffect(ChecklistWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid checklist'))
      )
      const id = yield* random.uuidV4()
      const created = yield* insertChecklist(id, write)
      if (created === undefined) {
        return yield* storageError('create checklist')
      }
      return created
    })

    const updateChecklist = Effect.fn('checklists.repo.updateChecklist')(function* (id: string, input: ChecklistWrite) {
      const { items: labels, ...fields } = yield* Schema.decodeEffect(ChecklistWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid checklist'))
      )
      const now = yield* Clock.currentTimeMillis
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [row] = yield* sql`UPDATE checklists
              SET title = ${fields.title}, subtitle = ${fields.subtitle}, schedule = ${fields.schedule},
                pinnedToBoard = ${fields.pinnedToBoard ? 1 : 0}, updatedAtMs = ${now}
              WHERE id = ${id} RETURNING createdAtMs`.pipe(Effect.flatMap(Schema.decodeUnknownEffect(CreationRows)))
            if (row === undefined) {
              return yield* notFound()
            }
            const previous = yield* sql`SELECT id, label, sortOrder FROM checklist_items
              WHERE checklistId = ${id} ORDER BY sortOrder`.pipe(Effect.flatMap(Schema.decodeUnknownEffect(ItemRows)))
            const items = yield* saveItems(id, labels, previous)
            return { ...fields, id, items, createdAtMs: row.createdAtMs, updatedAtMs: now }
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('update checklist')),
            SchemaError: () => Effect.fail(storageError('read checklist for update')),
          })
        )
    })

    const deleteChecklist = Effect.fn('checklists.repo.deleteChecklist')(function* (id: string) {
      const [removed] = yield* sql`DELETE FROM checklists WHERE id = ${id} RETURNING id`.pipe(
        Effect.mapError(() => storageError('delete checklist'))
      )
      if (removed === undefined) {
        return yield* notFound()
      }
    })

    const getChecklistWeek = Effect.fn('checklists.repo.getChecklistWeek')(function* (
      id: string,
      query: ChecklistWeekQuery
    ) {
      const { weekStartIso } = yield* Schema.decodeEffect(ChecklistWeekQuery)(query).pipe(
        Effect.mapError(() => invalid('Week start must be a valid Monday date'))
      )
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [checklist] = yield* sql`SELECT id FROM checklists WHERE id = ${id}`
            if (checklist === undefined) {
              return yield* notFound()
            }
            const rows = yield* sql`SELECT checklistId, itemId, dateIso, checked, updatedAtMs FROM checklist_checks
              WHERE checklistId = ${id}
                AND dateIso BETWEEN ${weekStartIso} AND COALESCE(date(${weekStartIso}, '+6 days'), '9999-12-31')
              ORDER BY dateIso, itemId`.pipe(Effect.flatMap(Schema.decodeUnknownEffect(CheckRows)))
            return {
              checklistId: id,
              weekStartIso,
              checks: Arr.map(rows, (row) => ({ ...row, checked: row.checked === 1 })),
            }
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('read checklist week')),
            SchemaError: () => Effect.fail(storageError('read stored checks')),
          })
        )
    })

    const toggleCheck = Effect.fn('checklists.repo.toggleCheck')(function* (id: string, input: ToggleCheckWrite) {
      const { itemId, dateIso, checked } = yield* Schema.decodeEffect(ToggleCheckWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid checklist check'))
      )
      const updatedAtMs = yield* Clock.currentTimeMillis
      const [saved] = yield* sql`INSERT INTO checklist_checks (checklistId, itemId, dateIso, checked, updatedAtMs)
        SELECT checklistId, id, ${dateIso}, ${checked ? 1 : 0}, ${updatedAtMs}
        FROM checklist_items WHERE checklistId = ${id} AND id = ${itemId}
        ON CONFLICT (checklistId, dateIso, itemId) DO UPDATE SET checked = excluded.checked, updatedAtMs = excluded.updatedAtMs
        RETURNING itemId`.pipe(Effect.mapError(() => storageError('save checklist check')))
      if (saved === undefined) {
        return yield* ChecklistNotFoundError.make({ message: 'Checklist item not found' })
      }
      return { checklistId: id, itemId, dateIso, checked, updatedAtMs }
    })

    const seedDemo = Effect.fn('checklists.repo.seedDemo')(() =>
      insertChecklist('demo-morning-routine', demoChecklist).pipe(Effect.asVoid)
    )

    return {
      listChecklists,
      createChecklist,
      updateChecklist,
      deleteChecklist,
      getChecklistWeek,
      toggleCheck,
      seedDemo,
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export const seedDemoChecklists = Effect.fn('checklists.seedDemo')(function* () {
  const repo = yield* ChecklistRepo
  yield* repo.seedDemo()
})
