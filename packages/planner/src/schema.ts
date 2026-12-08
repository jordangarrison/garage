import * as Schema from 'effect/Schema'

const Id = Schema.NonEmptyString
const Dollars = Schema.Natural
const Text = Schema.String
const ShortText = Schema.NonEmptyString.check(Schema.isPattern(/\S/u))

export const Effort = Schema.Literals(['small', 'half-day', 'day', 'multi-session'])
export type Effort = typeof Effort.Type

export const PieceStatus = Schema.Literals(['ready', 'in-progress', 'done', 'held', 'deferred'])
export type PieceStatus = typeof PieceStatus.Type

export const ProjectShape = Schema.Literals([
  'Repeatable deliverable',
  'System / exploratory',
  'Decision funnel',
  'Decision bundle + deferred',
  'Inbox',
])
export type ProjectShape = typeof ProjectShape.Type

// The spike has no independent project state: summarize the states of its pieces.
export const ProjectStatus = PieceStatus
export type ProjectStatus = typeof ProjectStatus.Type

export const PlannerTask = Schema.Struct({
  id: Id,
  pieceId: Id,
  label: Text,
  done: Schema.Boolean,
  sortOrder: Schema.Natural,
})
export type PlannerTask = typeof PlannerTask.Type

export const PlannerPiece = Schema.Struct({
  id: Id,
  projectId: Id,
  title: ShortText,
  status: PieceStatus,
  effort: Effort,
  cost: Schema.optionalKey(Dollars),
  costNote: Schema.optionalKey(Text),
  costSpread: Schema.optionalKey(Dollars),
  gate: Schema.optionalKey(Text),
  schedule: Schema.optionalKey(Text),
  owner: Schema.optionalKey(Text),
  summary: Schema.optionalKey(Text),
  emergent: Schema.optionalKey(Schema.Boolean),
  docTitle: Schema.optionalKey(Text),
  tasks: Schema.Array(PlannerTask),
  docIds: Schema.Array(Id),
})
export type PlannerPiece = typeof PlannerPiece.Type

export const PlannerProject = Schema.Struct({
  id: Id,
  name: ShortText,
  shape: ProjectShape,
  color: Text,
  status: ProjectStatus,
  statusLabel: Text,
  next: Schema.optionalKey(Text),
  costNote: Schema.optionalKey(Text),
  totalBudget: Dollars,
  spent: Dollars,
  monthlyImpact: Schema.optionalKey(Dollars),
  notes: Text,
  progress: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
  pieces: Schema.Array(PlannerPiece),
})
export type PlannerProject = typeof PlannerProject.Type

export const PlannerDocBlock = Schema.TaggedUnion({
  paragraph: { text: Text },
  heading: { text: Text },
  todo: { items: Schema.Array(Schema.Struct({ id: Id, label: Text, done: Schema.Boolean })) },
  link: { label: Text, url: Text },
  'piece-ref': { pieceId: Id },
})
export type PlannerDocBlock = typeof PlannerDocBlock.Type

export const PlannerDoc = Schema.Struct({
  id: Id,
  title: Text,
  kind: Text,
  updated: Text,
  projectId: Schema.optionalKey(Id),
  body: Text,
  bullets: Schema.Array(Text),
  blocks: Schema.Array(PlannerDocBlock),
})
export type PlannerDoc = typeof PlannerDoc.Type

export const PlannerCalendarEvent = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  startMs: Schema.Finite,
  endMs: Schema.Finite,
  allDay: Schema.Boolean,
})
export type PlannerCalendarEvent = typeof PlannerCalendarEvent.Type

export const PlannerPocket = Schema.Struct({
  id: Id,
  whenLabel: Text,
  duration: Text,
  fit: Text,
  note: Text,
  color: Schema.optionalKey(Text),
  source: Schema.optionalKey(Schema.Literals(['calendar', 'seed'])),
  matchedPieceId: Schema.optionalKey(Schema.String),
  matchedProjectId: Schema.optionalKey(Schema.String),
  startMs: Schema.optionalKey(Schema.Finite),
  endMs: Schema.optionalKey(Schema.Finite),
})
export type PlannerPocket = typeof PlannerPocket.Type

export const SpendMonth = Schema.Struct({ label: Text, oneTime: Dollars, spread: Dollars })
export type SpendMonth = typeof SpendMonth.Type

export const SpendAllocation = Schema.Struct({ name: Text, amount: Dollars, color: Text })
export type SpendAllocation = typeof SpendAllocation.Type

export const MoneySnapshot = Schema.Struct({
  cashOnHand: Dollars,
  avgMonthlyFlow: Dollars,
  committedSpend: Dollars,
  leverageSpread: Schema.Boolean,
  months: Schema.Array(SpendMonth),
  allocations: Schema.Array(SpendAllocation),
})
export type MoneySnapshot = typeof MoneySnapshot.Type

export const PlannerSnapshot = Schema.Struct({
  projects: Schema.Array(PlannerProject),
  docs: Schema.Array(PlannerDoc),
  pockets: Schema.Array(PlannerPocket),
  calendarEvents: Schema.Array(PlannerCalendarEvent),
  money: MoneySnapshot,
})
export type PlannerSnapshot = typeof PlannerSnapshot.Type

export const ToggleTaskWrite = Schema.Struct({ taskId: Id })
export type ToggleTaskWrite = typeof ToggleTaskWrite.Type

export const AddTaskWrite = Schema.Struct({ pieceId: Id, label: ShortText })
export type AddTaskWrite = typeof AddTaskWrite.Type

export const UpdateTaskWrite = Schema.Struct({
  taskId: Id,
  label: Schema.optionalKey(ShortText),
  done: Schema.optionalKey(Schema.Boolean),
})
export type UpdateTaskWrite = typeof UpdateTaskWrite.Type

export const DeleteTaskWrite = Schema.Struct({ taskId: Id })
export type DeleteTaskWrite = typeof DeleteTaskWrite.Type

export const UpdatePieceWrite = Schema.Struct({
  pieceId: Id,
  title: Schema.optionalKey(ShortText),
  status: Schema.optionalKey(PieceStatus),
  effort: Schema.optionalKey(Effort),
  cost: Dollars.pipe(Schema.NullOr, Schema.optionalKey),
  costNote: Text.pipe(Schema.NullOr, Schema.optionalKey),
  gate: Text.pipe(Schema.NullOr, Schema.optionalKey),
  schedule: Text.pipe(Schema.NullOr, Schema.optionalKey),
  summary: Text.pipe(Schema.NullOr, Schema.optionalKey),
})
export type UpdatePieceWrite = typeof UpdatePieceWrite.Type

export const CreateDocWrite = Schema.Struct({
  title: ShortText,
  kind: Schema.optionalKey(Text),
  projectId: Schema.optionalKey(Id),
  body: Schema.optionalKey(Text),
  bullets: Text.pipe(Schema.Array, Schema.optionalKey),
})
export type CreateDocWrite = typeof CreateDocWrite.Type

export const UpdateDocWrite = Schema.Struct({
  docId: Id,
  title: Schema.optionalKey(ShortText),
  kind: Schema.optionalKey(Text),
  projectId: Id.pipe(Schema.NullOr, Schema.optionalKey),
  body: Schema.optionalKey(Text),
  bullets: Text.pipe(Schema.Array, Schema.optionalKey),
  blocks: PlannerDocBlock.pipe(Schema.Array, Schema.optionalKey),
})
export type UpdateDocWrite = typeof UpdateDocWrite.Type

export const DeleteDocWrite = Schema.Struct({ docId: Id })
export type DeleteDocWrite = typeof DeleteDocWrite.Type

export const ToggleDocTodoWrite = Schema.Struct({ docId: Id, itemId: Id })
export type ToggleDocTodoWrite = typeof ToggleDocTodoWrite.Type

export const QuickCaptureWrite = Schema.Struct({
  title: ShortText,
  projectId: Schema.optionalKey(Id),
  effort: Schema.optionalKey(Effort),
  cost: Schema.optionalKey(Dollars),
  gate: Schema.optionalKey(Text),
  schedule: Schema.optionalKey(Text),
})
export type QuickCaptureWrite = typeof QuickCaptureWrite.Type

export const SetLeverageWrite = Schema.Struct({ spread: Schema.Boolean })
export type SetLeverageWrite = typeof SetLeverageWrite.Type

export const DuplicateProjectWrite = Schema.Struct({ projectId: Id, name: Schema.optionalKey(ShortText) })
export type DuplicateProjectWrite = typeof DuplicateProjectWrite.Type
