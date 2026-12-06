import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Checklist, ChecklistSchedule } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { DeleteChecklistCommand, SaveChecklistCommand } from '../api.js'
import { buildChecklistWrite } from '../checklist-helpers.js'

const Message = UiSchema.TaggedEnum({
  UpdatedTitle: { value: Schema.String },
  UpdatedSubtitle: { value: Schema.String },
  UpdatedSchedule: { value: ChecklistSchedule },
  UpdatedPin: { checked: Schema.Boolean },
  UpdatedItems: { value: Schema.String },
  SaveRequested: {},
  DeleteRequested: {},
  CancelledDelete: {},
  ConfirmedDelete: {},
  CloseRequested: {},
  WriteSucceeded: {},
  WriteFailed: { message: Schema.String },
})

const Events = UiSchema.TaggedEnum({ Closed: {} })

const fieldClass = 'touch-target w-full rounded-lg border border-rule-strong bg-paper px-3 py-2'
const buttonClass =
  'touch-target rounded-lg border border-rule-strong px-3 font-medium hover:bg-surface disabled:opacity-60'

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const ChecklistEditor = Html.component({
  name: 'ChecklistEditor',
  props: Schema.Struct({ checklist: Schema.Option(Checklist), pinNewToBoard: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({
    title: Schema.String,
    subtitle: Schema.String,
    schedule: ChecklistSchedule,
    pinnedToBoard: Schema.Boolean,
    itemLines: Schema.String,
    confirmingDelete: Schema.Boolean,
    busy: Schema.Boolean,
    error: Schema.Option(Schema.String),
  }),
  message: Message,
  events: Events,
}).make({
  init: ($) => {
    const checklist = Option.getOrUndefined($.props.checklist)
    return {
      title: checklist?.title ?? '',
      subtitle: checklist?.subtitle ?? '',
      schedule: checklist?.schedule ?? 'weekdays',
      pinnedToBoard: checklist?.pinnedToBoard ?? $.props.pinNewToBoard ?? false,
      itemLines: Arr.join(
        Arr.map(checklist?.items ?? [], (item) => item.label),
        '\n'
      ),
      confirmingDelete: false,
      busy: false,
      error: Option.none(),
    }
  },
  update: ($, message) =>
    Message.match(message, {
      UpdatedTitle: ({ value }) => $.evolve({ title: value }),
      UpdatedSubtitle: ({ value }) => $.evolve({ subtitle: value }),
      UpdatedSchedule: ({ value }) => $.evolve({ schedule: value }),
      UpdatedPin: ({ checked }) => $.evolve({ pinnedToBoard: checked }),
      UpdatedItems: ({ value }) => $.evolve({ itemLines: value }),
      DeleteRequested: () => $.evolve({ confirmingDelete: true, error: Option.none() }),
      CancelledDelete: () => $.evolve({ confirmingDelete: false }),
      CloseRequested: () => ($.model.busy ? $.model : $.emit(Events.Closed())),
      WriteSucceeded: () => $.emit(Events.Closed()),
      WriteFailed: ({ message }) => $.evolve({ busy: false, error: Option.some(message) }),
      SaveRequested: () => {
        if ($.model.busy || $.model.confirmingDelete) {
          return $.model
        }
        const write = buildChecklistWrite($.model)
        if (!write.ok) {
          return $.evolve({ error: Option.some(write.error) })
        }
        return $.evolve({ busy: true, error: Option.none() }).run(
          SaveChecklistCommand.make({
            id: Option.map($.props.checklist, (checklist) => checklist.id),
            payload: write.value,
          }).pipe(
            Command.match({
              onSuccess: () => Message.WriteSucceeded(),
              onFailure: () => Message.WriteFailed({ message: 'Could not save the checklist. Try again.' }),
            }),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      ConfirmedDelete: () => {
        if ($.model.busy || !$.model.confirmingDelete || Option.isNone($.props.checklist)) {
          return $.model
        }
        return $.evolve({ busy: true, error: Option.none() }).run(
          DeleteChecklistCommand.make({ id: $.props.checklist.value.id }).pipe(
            Command.match({
              onSuccess: () => Message.WriteSucceeded(),
              onFailure: () => Message.WriteFailed({ message: 'Could not delete the checklist. Try again.' }),
            }),
            Command.afterRefetch('5 seconds')
          )
        )
      },
    }),
  view: (h, model) => {
    const isEditing = Option.isSome(h.props.checklist)
    return h.dialog
      .modal(true)
      .attr('aria-labelledby', 'checklist-editor-title')
      .class(
        'paper-card m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto p-5 backdrop:bg-scrim/45 sm:p-6'
      )
      .on('cancel', Message.CloseRequested())
      .children(
        h.h2
          .id('checklist-editor-title')
          .class('mb-4 text-xl font-semibold')
          .children(isEditing ? 'Edit Checklist' : 'New Checklist'),
        h.form
          .class('flex flex-col gap-4 text-sm')
          .on('submit', Message.SaveRequested(), { preventDefault: true })
          .children(
            h.label.class('grid gap-1.5').children(
              h.span.class('font-semibold').children('Title'),
              h.input
                .attr('type', 'text')
                .attr('autofocus', '')
                .class(fieldClass)
                .disabled(model.busy)
                .value(model.title)
                .on('input', ({ value }) => Message.UpdatedTitle({ value }))
            ),
            h.label.class('grid gap-1.5').children(
              h.span.class('font-semibold').children('Subtitle (optional)'),
              h.input
                .attr('type', 'text')
                .class(fieldClass)
                .disabled(model.busy)
                .value(model.subtitle)
                .on('input', ({ value }) => Message.UpdatedSubtitle({ value }))
            ),
            h.label.class('grid gap-1.5').children(
              h.span.class('font-semibold').children('Schedule'),
              h.select
                .class(fieldClass)
                .disabled(model.busy)
                .on('change', ({ value }) =>
                  Message.UpdatedSchedule({ value: value === 'daily' ? 'daily' : 'weekdays' })
                )
                .children(
                  h.option
                    .attr('value', 'weekdays')
                    .selected(model.schedule === 'weekdays')
                    .children('Weekdays (Mon–Fri)'),
                  h.option
                    .attr('value', 'daily')
                    .selected(model.schedule === 'daily')
                    .children('Every day (Mon–Sun)')
                )
            ),
            h.label.class('touch-target flex w-fit cursor-pointer items-center gap-2.5 font-semibold').children(
              h.input
                .attr('type', 'checkbox')
                .class('size-5 accent-action')
                .disabled(model.busy)
                .checked(model.pinnedToBoard)
                .on('change', ({ checked }) => Message.UpdatedPin({ checked })),
              'Pin to Home & Wall Board'
            ),
            h.label.class('grid gap-1.5').children(
              h.span.class('font-semibold').children('Reminders'),
              h.textarea
                .attr('rows', '5')
                .attr('aria-describedby', 'checklist-items-hint')
                .class(fieldClass)
                .disabled(model.busy)
                .value(model.itemLines)
                .on('input', ({ value }) => Message.UpdatedItems({ value })),
              h.span
                .id('checklist-items-hint')
                .class('text-secondary')
                .children('One reminder per line. Renaming a reminder clears its past checks.')
            ),
            Option.match(model.error, {
              onNone: () => undefined,
              onSome: (error) => h.p.attr('role', 'alert').class('text-danger').children(error),
            }),
            model.confirmingDelete
              ? h.div.class('grid gap-3 border-t border-rule pt-4').children(
                  h.p.attr('role', 'status').children('Delete this checklist and all of its saved checks?'),
                  h.div.class('flex flex-wrap justify-end gap-2').children(
                    h.button
                      .attr('type', 'button')
                      .class(buttonClass)
                      .disabled(model.busy)
                      .on('click', Message.CancelledDelete())
                      .children('Keep checklist'),
                    h.button
                      .attr('type', 'button')
                      .class(
                        'touch-target rounded-lg bg-danger-action px-4 font-semibold text-on-danger disabled:opacity-60'
                      )
                      .disabled(model.busy)
                      .on('click', Message.ConfirmedDelete())
                      .children(model.busy ? 'Deleting…' : 'Delete checklist')
                  )
                )
              : h.div.class('flex flex-wrap justify-end gap-2 border-t border-rule pt-4').children(
                  isEditing &&
                    h.button
                      .attr('type', 'button')
                      .class(`${buttonClass} mr-auto text-danger`)
                      .disabled(model.busy)
                      .on('click', Message.DeleteRequested())
                      .children('Delete…'),
                  h.button
                    .attr('type', 'button')
                    .class(buttonClass)
                    .disabled(model.busy)
                    .on('click', Message.CloseRequested())
                    .children('Cancel'),
                  h.button
                    .attr('type', 'submit')
                    .class('touch-target rounded-lg bg-action px-4 font-semibold text-on-action disabled:opacity-60')
                    .disabled(model.busy)
                    .children(model.busy ? 'Saving…' : 'Save checklist')
                )
          )
      )
  },
})
