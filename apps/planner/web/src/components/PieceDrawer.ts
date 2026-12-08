import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  Effort,
  effortLabel,
  formatDollars,
  PieceStatus,
  pieceTaskSummary,
  PlannerDoc,
  PlannerPiece,
} from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { AddTask, DeleteTask, ToggleTask, UpdatePiece, UpdateTask } from '../api.js'
import { documentsPath } from '../routes.js'
import { dialog, piecePills } from '../view-helpers.js'

const PieceDraft = Schema.Struct({
  title: Schema.String,
  status: PieceStatus,
  effort: Effort,
  cost: Schema.String,
  gate: Schema.String,
  schedule: Schema.String,
  summary: Schema.String,
})
const PieceTextField = Schema.Literals(['title', 'cost', 'gate', 'schedule', 'summary'])
const TaskDraft = Schema.Struct({ taskId: Schema.String, label: Schema.String })
const Message = UiSchema.TaggedEnum({
  Close: {},
  EditPiece: {},
  CancelPiece: {},
  ChangedPieceText: { field: PieceTextField, value: Schema.String },
  ChangedStatus: { value: PieceStatus },
  ChangedEffort: { value: Effort },
  SavePiece: {},
  PieceSaved: {},
  ToggleTask: { taskId: Schema.String },
  EditTask: TaskDraft.fields,
  CancelTask: {},
  ChangedTaskLabel: { value: Schema.String },
  SaveTask: {},
  TaskSaved: {},
  DeleteTask: { taskId: Schema.String },
  ChangedNewTask: { value: Schema.String },
  AddTask: {},
  TaskAdded: {},
  Finished: {},
  Failed: { error: Schema.String },
})
const Events = UiSchema.TaggedEnum({ Closed: {} })
const finish = (message: typeof Message.Type) =>
  Command.match({
    onSuccess: () => message,
    onFailure: ({ message: error }: { readonly message: string }) => Message.Failed({ error }),
  })

const nullableText = (text: string) => Str.trim(text) || null

const pieceEditor = (h: Html.H<typeof Message.Type>, draft: typeof PieceDraft.Type, busy: boolean) => {
  const textField = (label: string, field: typeof PieceTextField.Type) =>
    h.label.class('capture-field').children(
      label,
      h.input
        .attr('type', field === 'cost' ? 'number' : 'text')
        .attr('min', field === 'cost' ? '0' : undefined)
        .attr('step', field === 'cost' ? '1' : undefined)
        .value(draft[field])
        .disabled(busy)
        .on('input', ({ value }) => Message.ChangedPieceText({ field, value }))
    )
  return h.form
    .class('inline-editor')
    .on('submit', Message.SavePiece(), { preventDefault: true })
    .children(
      textField('Title', 'title'),
      h.div.class('inline-editor-fields').children(
        h.label.class('capture-field').children(
          'Status',
          h.select
            .attr('aria-label', 'Status')
            .value(draft.status)
            .disabled(busy)
            .on('change', ({ value }) =>
              Message.ChangedStatus({
                value: Arr.findFirst(PieceStatus.literals, (status) => status === value).pipe(
                  Option.getOrElse(() => draft.status)
                ),
              })
            )
            .children(
              ...Arr.map(PieceStatus.literals, (status) =>
                h.option
                  .attr('value', status)
                  .selected(status === draft.status)
                  .children(status)
              )
            )
        ),
        h.label.class('capture-field').children(
          'Effort',
          h.select
            .attr('aria-label', 'Effort')
            .value(draft.effort)
            .disabled(busy)
            .on('change', ({ value }) =>
              Message.ChangedEffort({
                value: Arr.findFirst(Effort.literals, (effort) => effort === value).pipe(
                  Option.getOrElse(() => draft.effort)
                ),
              })
            )
            .children(
              ...Arr.map(Effort.literals, (effort) =>
                h.option
                  .attr('value', effort)
                  .selected(effort === draft.effort)
                  .children(effortLabel(effort))
              )
            )
        )
      ),
      textField('Cost ($)', 'cost'),
      textField('Soft gate', 'gate'),
      textField('Schedule', 'schedule'),
      h.label.class('capture-field').children(
        'Summary',
        h.textarea
          .attr('rows', '4')
          .value(draft.summary)
          .disabled(busy)
          .on('input', ({ value }) => Message.ChangedPieceText({ field: 'summary', value }))
      ),
      h.div
        .class('actions')
        .children(
          h.button.class('btn-primary').attr('type', 'submit').disabled(busy).children('Save'),
          h.button
            .class('btn-ghost')
            .attr('type', 'button')
            .disabled(busy)
            .on('click', Message.CancelPiece())
            .children('Cancel')
        )
    )
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const PieceDrawer = Html.component({
  name: 'PieceDrawer',
  props: Schema.Struct({
    piece: PlannerPiece,
    projectName: Schema.String,
    projectColor: Schema.String,
    docs: Schema.Array(PlannerDoc),
  }),
  model: Schema.Struct({
    pieceDraft: Schema.NullOr(PieceDraft),
    taskDraft: Schema.NullOr(TaskDraft),
    newTask: Schema.String,
    busy: Schema.Boolean,
    error: Schema.String,
  }),
  message: Message,
  events: Events,
}).make({
  init: () => ({ pieceDraft: null, taskDraft: null, newTask: '', busy: false, error: '' }),
  update: ($, message) => {
    const {
      model,
      props: { piece },
    } = $
    const { pieceDraft, taskDraft, busy } = model
    const start = () => $.evolve({ busy: true, error: '' })
    return Match.valueTags(message, {
      Close: () => (busy ? model : $.emit(Events.Closed())),
      EditPiece: () =>
        $.evolve({
          error: '',
          pieceDraft: {
            title: piece.title,
            status: piece.status,
            effort: piece.effort,
            cost: piece.cost === undefined ? '' : String(piece.cost),
            gate: piece.gate ?? '',
            schedule: piece.schedule ?? '',
            summary: piece.summary ?? '',
          },
        }),
      CancelPiece: () => $.evolve({ pieceDraft: null, error: '' }),
      ChangedPieceText: ({ field, value }) =>
        pieceDraft === null ? model : $.evolve({ pieceDraft: { ...pieceDraft, [field]: value } }),
      ChangedStatus: ({ value }) =>
        pieceDraft === null ? model : $.evolve({ pieceDraft: { ...pieceDraft, status: value } }),
      ChangedEffort: ({ value }) =>
        pieceDraft === null ? model : $.evolve({ pieceDraft: { ...pieceDraft, effort: value } }),
      SavePiece: () => {
        if (busy || pieceDraft === null) {
          return model
        }
        const { title, status, effort, cost, gate, schedule, summary } = pieceDraft
        const dollars = Str.trim(cost) === '' ? null : Number(cost)
        if (Str.trim(title) === '') {
          return $.evolve({ error: 'Give the piece a title.' })
        }
        if (dollars !== null && (!Number.isSafeInteger(dollars) || dollars < 0)) {
          return $.evolve({ error: 'Enter a cost in whole dollars, or leave it blank.' })
        }
        return start().run(
          UpdatePiece.make({
            pieceId: piece.id,
            title: Str.trim(title),
            status,
            effort,
            cost: dollars,
            gate: nullableText(gate),
            schedule: nullableText(schedule),
            summary: nullableText(summary),
          }).pipe(finish(Message.PieceSaved()), Command.afterRefetch('5 seconds'))
        )
      },
      PieceSaved: () => $.evolve({ busy: false, pieceDraft: null }),
      ToggleTask: ({ taskId }) =>
        start().run(ToggleTask.make({ taskId }).pipe(finish(Message.Finished()), Command.afterRefetch('5 seconds'))),
      EditTask: ({ taskId, label }) => $.evolve({ error: '', taskDraft: { taskId, label } }),
      CancelTask: () => $.evolve({ taskDraft: null, error: '' }),
      ChangedTaskLabel: ({ value }) =>
        taskDraft === null ? model : $.evolve({ taskDraft: { ...taskDraft, label: value } }),
      SaveTask: () => {
        if (busy || taskDraft === null) {
          return model
        }
        const label = Str.trim(taskDraft.label)
        if (label === '') {
          return $.evolve({ error: 'Give the task a label.' })
        }
        return start().run(
          UpdateTask.make({ taskId: taskDraft.taskId, label }).pipe(
            finish(Message.TaskSaved()),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      TaskSaved: () => $.evolve({ busy: false, taskDraft: null }),
      DeleteTask: ({ taskId }) =>
        start().run(DeleteTask.make({ taskId }).pipe(finish(Message.Finished()), Command.afterRefetch('5 seconds'))),
      ChangedNewTask: ({ value }) => $.evolve({ newTask: value }),
      AddTask: () => {
        const label = Str.trim(model.newTask)
        if (busy || label === '') {
          return model
        }
        return start().run(
          AddTask.make({ pieceId: piece.id, label }).pipe(
            finish(Message.TaskAdded()),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      TaskAdded: () => $.evolve({ busy: false, newTask: '' }),
      Finished: () => $.evolve({ busy: false }),
      Failed: ({ error }) => $.evolve({ busy: false, error }),
    })
  },
  view: (h, { pieceDraft, taskDraft, newTask, busy, error }) => {
    const { piece, projectName, projectColor, docs } = h.props
    const { done, total } = pieceTaskSummary(piece)
    const smallButton = (label: string, message: typeof Message.Type, name = label, danger = false) =>
      h.button
        .class('edit-button', danger && 'edit-danger')
        .attr('type', 'button')
        .attr('aria-label', name)
        .disabled(busy)
        .on('click', message)
        .children(label)
    return dialog(h)(
      piece.title,
      Message.Close(),
      h.div.class('pd-drawer').children(
        h.div.class('pd-drawer-inner').children(
          h.div
            .class('pd-drawer-head')
            .children(
              h.span.class('pd-drawer-proj').style({ color: projectColor }).children(projectName),
              h.div
                .class('edit-actions')
                .children(
                  pieceDraft === null && smallButton('Edit', Message.EditPiece(), 'Edit piece'),
                  h.button
                    .class('pd-close')
                    .attr('type', 'button')
                    .attr('aria-label', 'Close piece')
                    .disabled(busy)
                    .on('click', Message.Close())
                    .children('✕')
                )
            ),
          h.h2.class('pd-drawer-name').children(piece.title),
          error !== '' && h.p.class('form-error').attr('role', 'alert').children(error),
          pieceDraft === null
            ? h.div.children(
                h.div.class('pd-drawer-pills').children(...piecePills(h)(piece, 'drawer')),
                piece.gate !== undefined &&
                  h.div
                    .class('pd-gate-box')
                    .children(
                      h.span.class('pd-gate-x').children('⤬'),
                      h.div.children(
                        h.div.class('pd-gate-title').children(`Held — ${piece.gate}`),
                        h.div
                          .class('pd-gate-sub')
                          .children('A soft gate, not a hard dependency. It just explains why this cannot happen yet.')
                      )
                    ),
                piece.summary !== undefined && h.p.class('pd-note').children(piece.summary),
                (piece.costNote !== undefined || piece.costSpread !== undefined) &&
                  h.div
                    .class('pd-note')
                    .children(
                      piece.costNote,
                      piece.costSpread !== undefined &&
                        h.div.children(`${formatDollars(piece.costSpread)} / month when spread`)
                    )
              )
            : pieceEditor(h, pieceDraft, busy),
          h.div.class('pd-checklist').children(
            h.div
              .class('pd-checklist-head')
              .children(
                h.h3.class('pd-checklist-k').children('CHECKLIST'),
                h.span.class('pd-checklist-count').children(`${done}/${total}`)
              ),
            h.div.class('pd-tasks').children(
              ...Arr.map(piece.tasks, (task) =>
                h.div.key(task.id).children(
                  taskDraft?.taskId === task.id
                    ? h.form
                        .class('task-edit-row')
                        .on('submit', Message.SaveTask(), { preventDefault: true })
                        .children(
                          h.input
                            .attr('aria-label', 'Task label')
                            .value(taskDraft.label)
                            .disabled(busy)
                            .on('input', ({ value }) => Message.ChangedTaskLabel({ value })),
                          h.button.class('edit-button').attr('type', 'submit').disabled(busy).children('Save'),
                          smallButton('Cancel', Message.CancelTask())
                        )
                    : h.div.class('task-edit-row').children(
                        h.label.class('pd-task').children(
                          h.input
                            .attr('type', 'checkbox')
                            .class('pd-checkbox')
                            .checked(task.done)
                            .disabled(busy)
                            .on('change', Message.ToggleTask({ taskId: task.id })),
                          h.span.class('pd-task-label', task.done && 'pd-task-done').children(task.label)
                        ),
                        smallButton(
                          'Edit',
                          Message.EditTask({ taskId: task.id, label: task.label }),
                          `Edit task: ${task.label}`
                        ),
                        smallButton('×', Message.DeleteTask({ taskId: task.id }), `Delete task: ${task.label}`, true)
                      )
                )
              ),
              h.form
                .class('task-edit-row task-add-row')
                .on('submit', Message.AddTask(), { preventDefault: true })
                .children(
                  h.input
                    .attr('aria-label', 'Add a task')
                    .attr('placeholder', 'Add a task…')
                    .value(newTask)
                    .disabled(busy)
                    .on('input', ({ value }) => Message.ChangedNewTask({ value })),
                  h.button
                    .class('edit-button')
                    .attr('type', 'submit')
                    .disabled(busy || Str.trim(newTask) === '')
                    .children('Add')
                )
            )
          ),
          ...Arr.map(docs, (doc) =>
            h.a
              .class('pd-docbox')
              .attr('href', documentsPath(doc.id))
              .children(
                h.span.class('pd-docbox-icon'),
                h.div
                  .class('pd-docbox-body')
                  .children(
                    h.div.class('pd-docbox-title').children(doc.title),
                    h.div.class('pd-docbox-sub').children('linked document')
                  ),
                h.span.class('pd-docbox-arrow').children('→')
              )
          ),
          docs.length === 0 &&
            piece.docTitle !== undefined &&
            h.div
              .class('pd-docbox')
              .children(
                h.span.class('pd-docbox-icon'),
                h.div
                  .class('pd-docbox-body')
                  .children(
                    h.div.class('pd-docbox-title').children(piece.docTitle),
                    h.div.class('pd-docbox-sub').children('document not in the library')
                  )
              )
        )
      ),
      true
    )
  },
})
