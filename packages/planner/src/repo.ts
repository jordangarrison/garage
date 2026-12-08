import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as SqlClient from 'effect/sql/SqlClient'
import * as Str from 'effect/String'
import * as Struct from 'effect/Struct'
import type * as Types from 'effect/Types'

import { PlannerNotFoundError, PlannerRepoError, PlannerValidationError } from './errors.js'
import { summarizePieces } from './helpers.js'
import {
  AddTaskWrite,
  CreateDocWrite,
  DuplicateProjectWrite,
  MoneySnapshot,
  PlannerDoc,
  PlannerPiece,
  PlannerPocket,
  PlannerProject,
  PlannerTask,
  QuickCaptureWrite,
  UpdateDocWrite,
  UpdatePieceWrite,
  UpdateTaskWrite,
} from './schema.js'
import type {
  DeleteDocWrite,
  DeleteTaskWrite,
  PlannerSnapshot,
  SetLeverageWrite,
  ToggleDocTodoWrite,
  ToggleTaskWrite,
} from './schema.js'
import { demoPlannerSnapshot } from './seed.js'

const Id = PlannerProject.fields.id
const IdRows = Schema.Array(Schema.Struct({ id: Id }))
const DoneRows = Schema.Array(Schema.Struct({ done: Schema.BooleanFromBit }))
const TaskRows = Schema.Array(PlannerTask.mapFields((fields) => ({ ...fields, done: Schema.BooleanFromBit })))

const projectMetadataKeys = ['id', 'pieces', 'status', 'statusLabel', 'next'] as const
const ProjectMetadataJson = Schema.fromJsonString(
  Schema.Struct(Struct.omit(PlannerProject.fields, projectMetadataKeys))
)
const PieceMetadataJson = Schema.fromJsonString(
  Schema.Struct(Struct.omit(PlannerPiece.fields, ['id', 'projectId', 'tasks']))
)
const MoneyFiguresJson = Schema.fromJsonString(Schema.Struct(Struct.omit(MoneySnapshot.fields, ['leverageSpread'])))
const DocJson = Schema.fromJsonString(PlannerDoc)
const PocketJson = Schema.fromJsonString(PlannerPocket)
const ProjectRows = Schema.Array(Schema.Struct({ id: Id, metadata: ProjectMetadataJson }))
const PieceRows = Schema.Array(Schema.Struct({ id: Id, projectId: Id, metadata: PieceMetadataJson }))
const DocRows = Schema.Array(Schema.Struct({ doc: DocJson }))
const PocketRows = Schema.Array(Schema.Struct({ pocket: PocketJson }))
const MoneyRows = Schema.Array(
  Schema.Struct({
    leverageSpread: Schema.BooleanFromBit,
    figures: MoneyFiguresJson,
  })
)

const storageError = (operation: string) => PlannerRepoError.make({ message: `Could not ${operation}` })
const invalid = (message: string) => PlannerValidationError.make({ message })
const missingProject = () => PlannerNotFoundError.make({ message: 'Planner project not found' })
const missingPiece = () => PlannerNotFoundError.make({ message: 'Planner piece not found' })
const missingTask = () => PlannerNotFoundError.make({ message: 'Planner task not found' })
const missingDoc = () => PlannerNotFoundError.make({ message: 'Planner document not found' })
const emptyFigures = { cashOnHand: 0, avgMonthlyFlow: 0, committedSpend: 0, months: [], allocations: [] }

const toggleTodoItem = (blocks: PlannerDoc['blocks'], itemId: string) => {
  for (const [blockIndex, block] of blocks.entries()) {
    if (Predicate.isTagged(block, 'todo')) {
      const itemIndex = Arr.findFirstIndex(block.items, (item) => item.id === itemId)
      if (Option.isSome(itemIndex)) {
        const items = Arr.map(block.items, (item, index) =>
          index === itemIndex.value ? { ...item, done: !item.done } : item
        )
        return Arr.map(blocks, (current, index) => (index === blockIndex ? { ...block, items } : current))
      }
    }
  }
  return undefined
}

export class PlannerRepo extends Context.Service<PlannerRepo>()('@garage/planner/repo/PlannerRepo', {
  make: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const random = yield* SecureRandom.SecureRandom

    yield* sql`PRAGMA foreign_keys = ON`.pipe(Effect.mapError(() => storageError('enable planner foreign keys')))
    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`CREATE TABLE IF NOT EXISTS planner_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        leverage_spread INTEGER NOT NULL CHECK (leverage_spread IN (0, 1)),
        figures TEXT NOT NULL
      )`
          const figures = yield* Schema.encodeEffect(MoneyFiguresJson)(emptyFigures)
          yield* sql`INSERT INTO planner_settings (id, leverage_spread, figures)
        VALUES (1, 0, ${figures}) ON CONFLICT (id) DO NOTHING`
          yield* sql`CREATE TABLE IF NOT EXISTS planner_projects (
        position INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        metadata TEXT NOT NULL
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS planner_pieces (
        position INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        project_id TEXT NOT NULL REFERENCES planner_projects (id) ON DELETE CASCADE,
        metadata TEXT NOT NULL
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS planner_tasks (
        id TEXT PRIMARY KEY NOT NULL,
        piece_id TEXT NOT NULL REFERENCES planner_pieces (id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        done INTEGER NOT NULL CHECK (done IN (0, 1)),
        sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
        UNIQUE (piece_id, sort_order)
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS planner_docs (
        position INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        doc TEXT NOT NULL
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS planner_pockets (
        position INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        pocket TEXT NOT NULL
      )`
        })
      )
      .pipe(Effect.mapError(() => storageError('migrate planner tables')))

    const insertPiece = Effect.fn('planner.repo.insertPiece')(function* ({
      id,
      projectId,
      tasks,
      ...metadata
    }: PlannerPiece) {
      const encoded = yield* Schema.encodeEffect(PieceMetadataJson)(metadata)
      yield* sql`INSERT INTO planner_pieces (id, project_id, metadata) VALUES (${id}, ${projectId}, ${encoded})`
      yield* Effect.forEach(
        tasks,
        (task) =>
          sql`INSERT INTO planner_tasks (id, piece_id, label, done, sort_order)
          VALUES (${task.id}, ${id}, ${task.label}, ${task.done ? 1 : 0}, ${task.sortOrder})`,
        { concurrency: 1, discard: true }
      )
    })

    const insertProject = Effect.fn('planner.repo.insertProject')(function* (project: PlannerProject) {
      const { id, pieces } = project
      const metadata = yield* Schema.encodeEffect(ProjectMetadataJson)(Struct.omit(project, projectMetadataKeys))
      yield* sql`INSERT INTO planner_projects (id, metadata) VALUES (${id}, ${metadata})`
      yield* Effect.forEach(pieces, insertPiece, { concurrency: 1, discard: true })
    })

    const readProjects = Effect.fn('planner.repo.readProjects')(function* () {
      const projects = yield* sql`SELECT id, metadata FROM planner_projects ORDER BY position`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(ProjectRows))
      )
      const pieces =
        yield* sql`SELECT id, project_id AS projectId, metadata FROM planner_pieces ORDER BY position`.pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(PieceRows))
        )
      const tasks = yield* sql`SELECT id, piece_id AS pieceId, label, done, sort_order AS sortOrder
        FROM planner_tasks ORDER BY sort_order`.pipe(Effect.flatMap(Schema.decodeUnknownEffect(TaskRows)))
      const piecesByProject = Arr.groupBy(pieces, (piece) => piece.projectId)
      const tasksByPiece = Arr.groupBy(tasks, (task) => task.pieceId)
      return Arr.map(projects, ({ id, metadata }) => {
        const projectPieces = Arr.map(
          Option.getOrElse(Record.get(piecesByProject, id), () => []),
          (piece) => ({
            id: piece.id,
            projectId: id,
            ...piece.metadata,
            tasks: Option.getOrElse(Record.get(tasksByPiece, piece.id), () => []),
          })
        )
        return { id, ...metadata, ...summarizePieces(projectPieces), pieces: projectPieces }
      })
    })

    const seedDemo = Effect.fn('planner.repo.seedDemo')(function* () {
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [existing] = yield* sql`SELECT id FROM planner_projects LIMIT 1`
            if (existing !== undefined) {
              return
            }
            const { projects, docs, pockets, money } = demoPlannerSnapshot
            yield* Effect.forEach(projects, insertProject, { concurrency: 1, discard: true })
            yield* Effect.forEach(
              docs,
              (doc) =>
                Schema.encodeEffect(DocJson)(doc).pipe(
                  Effect.flatMap((encoded) => sql`INSERT INTO planner_docs (id, doc) VALUES (${doc.id}, ${encoded})`)
                ),
              { concurrency: 1, discard: true }
            )
            yield* Effect.forEach(
              pockets,
              (pocket) =>
                Schema.encodeEffect(PocketJson)(pocket).pipe(
                  Effect.flatMap(
                    (encoded) => sql`INSERT INTO planner_pockets (id, pocket) VALUES (${pocket.id}, ${encoded})`
                  )
                ),
              { concurrency: 1, discard: true }
            )
            const figures = yield* Schema.encodeEffect(MoneyFiguresJson)(Struct.omit(money, ['leverageSpread']))
            yield* sql`UPDATE planner_settings SET figures = ${figures} WHERE id = 1`
          })
        )
        .pipe(Effect.mapError(() => storageError('seed planner')))
    })

    const getSnapshot = Effect.fn('planner.repo.getSnapshot')(() =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const projects = yield* readProjects()
            const docs = yield* sql`SELECT doc FROM planner_docs ORDER BY position`.pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(DocRows))
            )
            const pockets = yield* sql`SELECT pocket FROM planner_pockets ORDER BY position`.pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(PocketRows))
            )
            const [money] =
              yield* sql`SELECT leverage_spread AS leverageSpread, figures FROM planner_settings WHERE id = 1`.pipe(
                Effect.flatMap(Schema.decodeUnknownEffect(MoneyRows))
              )
            if (money === undefined) {
              return yield* storageError('read planner settings')
            }
            const snapshot: PlannerSnapshot = {
              projects,
              docs: Arr.map(docs, ({ doc }) => doc),
              pockets: Arr.map(pockets, ({ pocket }) => pocket),
              calendarEvents: [],
              money: { ...money.figures, leverageSpread: money.leverageSpread },
            }
            return snapshot
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('read planner snapshot')),
            SchemaError: () => Effect.fail(storageError('decode planner snapshot')),
          })
        )
    )

    const toggleTask = Effect.fn('planner.repo.toggleTask')(function* ({ taskId }: ToggleTaskWrite) {
      const [updated] = yield* sql`UPDATE planner_tasks SET done = 1 - done WHERE id = ${taskId} RETURNING done`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(DoneRows)),
        Effect.mapError(() => storageError('toggle planner task'))
      )
      if (updated === undefined) {
        return yield* missingTask()
      }
      return { taskId, done: updated.done }
    })

    const addTask = Effect.fn('planner.repo.addTask')(function* (input: AddTaskWrite) {
      const { pieceId, label } = yield* Schema.decodeEffect(AddTaskWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner task'))
      )
      const id = yield* random.uuidV4()
      const [task] = yield* sql`INSERT INTO planner_tasks (id, piece_id, label, done, sort_order)
        SELECT ${id}, piece.id, ${label}, 0,
          (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM planner_tasks WHERE piece_id = piece.id)
        FROM planner_pieces AS piece WHERE piece.id = ${pieceId}
        RETURNING id, piece_id AS pieceId, label, done, sort_order AS sortOrder`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(TaskRows)),
        Effect.mapError(() => storageError('add planner task'))
      )
      return task === undefined ? yield* missingPiece() : task
    })

    const updateTask = Effect.fn('planner.repo.updateTask')(function* (input: UpdateTaskWrite) {
      const { taskId, label, done } = yield* Schema.decodeEffect(UpdateTaskWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner task update'))
      )
      const doneBit = done === undefined ? null : done ? 1 : 0
      const [task] = yield* sql`UPDATE planner_tasks
        SET label = COALESCE(${label ?? null}, label), done = COALESCE(${doneBit}, done)
        WHERE id = ${taskId}
        RETURNING id, piece_id AS pieceId, label, done, sort_order AS sortOrder`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(TaskRows)),
        Effect.mapError(() => storageError('update planner task'))
      )
      return task === undefined ? yield* missingTask() : task
    })

    const deleteTask = Effect.fn('planner.repo.deleteTask')(function* ({ taskId }: DeleteTaskWrite) {
      const [deleted] = yield* sql`DELETE FROM planner_tasks WHERE id = ${taskId} RETURNING id`.pipe(
        Effect.mapError(() => storageError('delete planner task'))
      )
      return deleted === undefined ? yield* missingTask() : { taskId }
    })

    const savePieceMetadata = Effect.fn('planner.repo.savePieceMetadata')(function* (
      pieceId: string,
      metadata: typeof PieceMetadataJson.Type
    ) {
      const encoded = yield* Schema.encodeEffect(PieceMetadataJson)(metadata)
      yield* sql`UPDATE planner_pieces SET metadata = ${encoded} WHERE id = ${pieceId}`
    })

    const updatePiece = Effect.fn('planner.repo.updatePiece')(function* (input: UpdatePieceWrite) {
      const write = yield* Schema.decodeEffect(UpdatePieceWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner piece update'))
      )
      const { pieceId } = write
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [piece] = yield* sql`SELECT id, project_id AS projectId, metadata
              FROM planner_pieces WHERE id = ${pieceId}`.pipe(Effect.flatMap(Schema.decodeUnknownEffect(PieceRows)))
            if (piece === undefined) {
              return yield* missingPiece()
            }
            const { cost, costNote, gate, schedule, summary, ...metadata } = piece.metadata
            const {
              title = metadata.title,
              status = metadata.status,
              effort = metadata.effort,
              cost: nextCost = cost,
              costNote: nextCostNote = costNote,
              gate: nextGate = gate,
              schedule: nextSchedule = schedule,
              summary: nextSummary = summary,
            } = write
            const updated: Types.Mutable<typeof PieceMetadataJson.Type> = { ...metadata, title, status, effort }
            if (Predicate.isNotNullish(nextCost)) {
              updated.cost = nextCost
            }
            if (Predicate.isNotNullish(nextCostNote)) {
              updated.costNote = nextCostNote
            }
            if (Predicate.isNotNullish(nextGate)) {
              updated.gate = nextGate
            }
            if (Predicate.isNotNullish(nextSchedule)) {
              updated.schedule = nextSchedule
            }
            if (Predicate.isNotNullish(nextSummary)) {
              updated.summary = nextSummary
            }
            yield* savePieceMetadata(pieceId, updated)
            const tasks = yield* sql`SELECT id, piece_id AS pieceId, label, done, sort_order AS sortOrder
              FROM planner_tasks WHERE piece_id = ${pieceId} ORDER BY sort_order`.pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(TaskRows))
            )
            return { id: pieceId, projectId: piece.projectId, ...updated, tasks }
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('update planner piece')),
            SchemaError: () => Effect.fail(storageError('read or encode planner piece')),
          })
        )
    })

    const requireProject = Effect.fn('planner.repo.requireProject')(function* (projectId: string) {
      const [project] = yield* sql`SELECT id FROM planner_projects WHERE id = ${projectId}`
      if (project === undefined) {
        return yield* missingProject()
      }
    })

    const readDoc = Effect.fn('planner.repo.readDoc')(function* (docId: string) {
      const [row] = yield* sql`SELECT doc FROM planner_docs WHERE id = ${docId}`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(DocRows))
      )
      return row === undefined ? yield* missingDoc() : row.doc
    })

    const saveDoc = Effect.fn('planner.repo.saveDoc')(function* (doc: PlannerDoc) {
      const encoded = yield* Schema.encodeEffect(DocJson)(doc)
      yield* sql`UPDATE planner_docs SET doc = ${encoded} WHERE id = ${doc.id}`
      return doc
    })

    const createDoc = Effect.fn('planner.repo.createDoc')(function* (input: CreateDocWrite) {
      const {
        title,
        kind = 'Note',
        projectId,
        body = '',
        bullets = [],
      } = yield* Schema.decodeEffect(CreateDocWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner document'))
      )
      const id = yield* random.uuidV4()
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const doc: Types.Mutable<PlannerDoc> = { id, title, kind, body, bullets, blocks: [], updated: 'Just now' }
            if (projectId !== undefined) {
              yield* requireProject(projectId)
              doc.projectId = projectId
            }
            const encoded = yield* Schema.encodeEffect(DocJson)(doc)
            yield* sql`INSERT INTO planner_docs (id, doc) VALUES (${id}, ${encoded})`
            return doc
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('create planner document')),
            SchemaError: () => Effect.fail(storageError('encode planner document')),
          })
        )
    })

    const updateDoc = Effect.fn('planner.repo.updateDoc')(function* (input: UpdateDocWrite) {
      const { docId, projectId, ...changes } = yield* Schema.decodeEffect(UpdateDocWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner document update'))
      )
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const { projectId: currentProjectId, ...doc } = yield* readDoc(docId)
            if (Predicate.isNotNullish(projectId)) {
              yield* requireProject(projectId)
            }
            const nextProjectId = projectId === undefined ? currentProjectId : projectId
            const updated: Types.Mutable<PlannerDoc> = { ...doc, ...changes, updated: 'Just now' }
            if (Predicate.isNotNullish(nextProjectId)) {
              updated.projectId = nextProjectId
            }
            return yield* saveDoc(updated)
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('update planner document')),
            SchemaError: () => Effect.fail(storageError('read or encode planner document')),
          })
        )
    })

    const deleteDoc = Effect.fn('planner.repo.deleteDoc')(function* ({ docId }: DeleteDocWrite) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [deleted] = yield* sql`DELETE FROM planner_docs WHERE id = ${docId} RETURNING id`
            if (deleted === undefined) {
              return yield* missingDoc()
            }
            const pieces = yield* sql`SELECT id, project_id AS projectId, metadata FROM planner_pieces AS piece
              WHERE EXISTS (SELECT 1 FROM json_each(piece.metadata, '$.docIds') WHERE value = ${docId})`.pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(PieceRows))
            )
            yield* Effect.forEach(
              pieces,
              ({ id, metadata }) =>
                savePieceMetadata(id, { ...metadata, docIds: Arr.filter(metadata.docIds, (id) => id !== docId) }),
              { concurrency: 1, discard: true }
            )
            return { docId }
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('delete planner document')),
            SchemaError: () => Effect.fail(storageError('read or encode planner piece links')),
          })
        )
    })

    const toggleDocTodo = Effect.fn('planner.repo.toggleDocTodo')(function* ({ docId, itemId }: ToggleDocTodoWrite) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const doc = yield* readDoc(docId)
            const blocks = toggleTodoItem(doc.blocks, itemId)
            if (blocks === undefined) {
              return yield* PlannerNotFoundError.make({ message: 'Planner document todo item not found' })
            }
            return yield* saveDoc({ ...doc, blocks, updated: 'Just now' })
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('toggle planner document todo')),
            SchemaError: () => Effect.fail(storageError('read or encode planner document')),
          })
        )
    })

    const quickCapture = Effect.fn('planner.repo.quickCapture')(function* (input: QuickCaptureWrite) {
      const { title, projectId, effort, ...details } = yield* Schema.decodeEffect(QuickCaptureWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner capture'))
      )
      const pieceId = yield* random.uuidV4()
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [project] = yield* (
              projectId === undefined
                ? sql`SELECT id FROM planner_projects ORDER BY position LIMIT 1`
                : sql`SELECT id FROM planner_projects WHERE id = ${projectId}`
            ).pipe(Effect.flatMap(Schema.decodeUnknownEffect(IdRows)))
            if (projectId !== undefined && project === undefined) {
              return yield* missingProject()
            }
            const targetId = project?.id ?? 'inbox'
            if (project === undefined) {
              yield* insertProject({
                id: targetId,
                name: 'Inbox',
                shape: 'Inbox',
                color: '#76855a',
                notes: '',
                totalBudget: 0,
                spent: 0,
                pieces: [],
                ...summarizePieces([]),
              })
            }
            const piece = {
              id: pieceId,
              projectId: targetId,
              title: Str.trim(title),
              status: 'ready',
              effort: effort ?? 'small',
              ...details,
              tasks: [],
              docIds: [],
            } satisfies PlannerPiece
            yield* insertPiece(piece)
            return piece
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('capture planner piece')),
            SchemaError: () => Effect.fail(storageError('read capture project')),
          })
        )
    })

    const setLeverage = Effect.fn('planner.repo.setLeverage')(function* ({ spread }: SetLeverageWrite) {
      yield* sql`UPDATE planner_settings SET leverage_spread = ${spread ? 1 : 0} WHERE id = 1`.pipe(
        Effect.mapError(() => storageError('set planner leverage'))
      )
      return { leverageSpread: spread }
    })

    const duplicateProject = Effect.fn('planner.repo.duplicateProject')(function* (input: DuplicateProjectWrite) {
      const { projectId, name } = yield* Schema.decodeEffect(DuplicateProjectWrite)(input).pipe(
        Effect.mapError(() => invalid('Invalid planner project copy'))
      )
      const id = yield* random.uuidV4()
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const projects = yield* readProjects()
            const source = Arr.findFirst(projects, (project) => project.id === projectId)
            if (Option.isNone(source)) {
              return yield* missingProject()
            }
            const pieces = yield* Effect.forEach(
              source.value.pieces,
              (piece) =>
                Effect.gen(function* () {
                  const pieceId = yield* random.uuidV4()
                  const tasks = yield* Effect.forEach(
                    piece.tasks,
                    (task) =>
                      Effect.map(random.uuidV4(), (taskId) => ({
                        ...task,
                        id: taskId,
                        pieceId,
                      })),
                    { concurrency: 1 }
                  )
                  return { ...piece, id: pieceId, projectId: id, tasks }
                }),
              { concurrency: 1 }
            )
            const copy = {
              ...source.value,
              id,
              name: name === undefined ? `${source.value.name} (copy)` : Str.trim(name),
              pieces,
            }
            yield* insertProject(copy)
            return copy
          })
        )
        .pipe(
          Effect.catchTags({
            SqlError: () => Effect.fail(storageError('duplicate planner project')),
            SchemaError: () => Effect.fail(storageError('decode source project')),
          })
        )
    })

    return {
      seedDemo,
      getSnapshot,
      toggleTask,
      quickCapture,
      setLeverage,
      duplicateProject,
      addTask,
      updateTask,
      deleteTask,
      updatePiece,
      createDoc,
      updateDoc,
      deleteDoc,
      toggleDocTodo,
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export const seedDemoPlanner = Effect.fn('planner.seedDemo')(function* () {
  const repo = yield* PlannerRepo
  yield* repo.seedDemo()
})
