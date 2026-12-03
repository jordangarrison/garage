import * as DateTime from 'effect/DateTime'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

const Id = Schema.NonEmptyString
const EpochMillis = Schema.Int.check(
  Schema.isBetween({ minimum: -8_640_000_000_000_000, maximum: 8_640_000_000_000_000 })
)

export const DateIso = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
  Schema.makeFilter((input) => {
    const date = DateTime.make(input)
    return Option.isSome(date) && DateTime.formatIsoDateUtc(date.value) === input
      ? undefined
      : 'Expected a valid calendar date'
  })
)
export type DateIso = typeof DateIso.Type

export const ChecklistSchedule = Schema.Literals(['weekdays', 'daily'])
export type ChecklistSchedule = typeof ChecklistSchedule.Type

export const ChecklistItem = Schema.Struct({
  id: Id,
  label: Schema.NonEmptyString,
  sortOrder: Schema.Natural,
})
export type ChecklistItem = typeof ChecklistItem.Type

const checklistFields = {
  title: Schema.NonEmptyString,
  subtitle: Schema.String,
  schedule: ChecklistSchedule,
  pinnedToBoard: Schema.Boolean,
}

export const Checklist = Schema.Struct({
  id: Id,
  ...checklistFields,
  items: Schema.Array(ChecklistItem),
  createdAtMs: EpochMillis,
  updatedAtMs: EpochMillis,
})
export type Checklist = typeof Checklist.Type

export const ChecklistWrite = Schema.Struct({
  ...checklistFields,
  items: Schema.Array(Schema.NonEmptyString),
})
export type ChecklistWrite = typeof ChecklistWrite.Type

const checkFields = {
  itemId: Id,
  dateIso: DateIso,
  checked: Schema.Boolean,
}

export const ChecklistCheck = Schema.Struct({
  checklistId: Id,
  ...checkFields,
  updatedAtMs: EpochMillis,
})
export type ChecklistCheck = typeof ChecklistCheck.Type

export const ToggleCheckWrite = Schema.Struct(checkFields)
export type ToggleCheckWrite = typeof ToggleCheckWrite.Type

const MondayIso = DateIso.check(
  Schema.makeFilter((input) => {
    const date = DateTime.make(input)
    return (Option.isSome(date) && DateTime.toPartsUtc(date.value).weekDay === 1) || 'Expected a Monday'
  })
)

export const ChecklistWeekQuery = Schema.Struct({ weekStartIso: MondayIso })
export type ChecklistWeekQuery = typeof ChecklistWeekQuery.Type

export const ChecklistWeekResponse = Schema.Struct({
  checklistId: Id,
  weekStartIso: MondayIso,
  checks: Schema.Array(ChecklistCheck),
})
export type ChecklistWeekResponse = typeof ChecklistWeekResponse.Type

export const ChecklistIdParams = Schema.Struct({ id: Id })
export const ListChecklistsResponse = Schema.Array(Checklist)
