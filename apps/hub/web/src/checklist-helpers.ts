import type { ChecklistCheck, ChecklistWeekResponse, ChecklistWrite } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

type ChecklistDraft = Omit<ChecklistWrite, 'items'> & { readonly itemLines: string }

type ChecklistValidation =
  | { readonly ok: true; readonly value: ChecklistWrite }
  | { readonly ok: false; readonly error: string }

export const buildChecklistWrite = (draft: ChecklistDraft): ChecklistValidation => {
  const title = Str.trim(draft.title)
  if (Str.isEmpty(title)) {
    return { ok: false, error: 'Enter a title for this checklist.' }
  }
  const items = Arr.filter(Arr.map(Str.split(/\r?\n/u)(draft.itemLines), Str.trim), Str.isNonEmpty)
  if (Arr.isArrayEmpty(items)) {
    return { ok: false, error: 'Enter at least one reminder.' }
  }
  return {
    ok: true,
    value: {
      title,
      subtitle: Str.trim(draft.subtitle),
      schedule: draft.schedule,
      pinnedToBoard: draft.pinnedToBoard,
      items,
    },
  }
}

const matchesCell = (check: ChecklistCheck, cell: Pick<ChecklistCheck, 'itemId' | 'dateIso'>): boolean =>
  check.itemId === cell.itemId && check.dateIso === cell.dateIso

export const isChecklistCellChecked = (input: {
  readonly week: ChecklistWeekResponse
  readonly itemId: string
  readonly dateIso: string
}): boolean =>
  Arr.findFirst(input.week.checks, (check) => matchesCell(check, input)).pipe(
    Option.map((check) => check.checked),
    Option.getOrElse(() => false)
  )

export const setWeekCheck = (input: {
  readonly week: ChecklistWeekResponse
  readonly check: ChecklistCheck
}): ChecklistWeekResponse => ({
  ...input.week,
  checks: Arr.append(
    Arr.filter(input.week.checks, (check) => !matchesCell(check, input.check)),
    input.check
  ),
})
