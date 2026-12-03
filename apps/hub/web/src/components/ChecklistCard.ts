import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Checklist, ToggleCheckWrite } from '@garage/checklists'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetChecklistWeek, ToggleChecklistCheckCommand } from '../api.js'
import { checklistWeekDates, formatDayLong, formatDayShort } from '../calendar-math.js'
import { isChecklistCellChecked } from '../checklist-helpers.js'

const Message = UiSchema.TaggedEnum({
  TappedCell: ToggleCheckWrite.fields,
  EditRequested: {},
  CheckFailed: {},
})

const Events = UiSchema.TaggedEnum({ EditRequested: {} })

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const ChecklistCard = Html.component({
  name: 'ChecklistCard',
  props: Schema.Struct({
    checklist: Checklist,
    weekStartIso: Schema.String,
    todayIso: Schema.String,
    editable: Schema.Boolean,
    highContrast: Schema.Boolean,
    compact: Schema.Boolean,
  }),
  model: Schema.Struct({ writeFailed: Schema.Boolean }),
  message: Message,
  events: Events,
  queries: {
    week: {
      query: GetChecklistWeek,
      args: ({ props }) => ({
        checklistId: props.checklist.id,
        weekStartIso: props.weekStartIso,
      }),
    },
  },
}).make({
  init: () => ({ writeFailed: false }),
  update: ($, message) =>
    Message.match(message, {
      EditRequested: () => $.emit(Events.EditRequested()),
      CheckFailed: () => $.evolve({ writeFailed: true }),
      TappedCell: ({ itemId, dateIso, checked }) =>
        $.evolve({ writeFailed: false }).run(
          ToggleChecklistCheckCommand.make({
            checklistId: $.props.checklist.id,
            weekStartIso: $.props.weekStartIso,
            itemId,
            dateIso,
            checked,
          }).pipe(
            Command.match({ onSuccess: () => Component.noop, onFailure: () => Message.CheckFailed() }),
            Command.afterRefetch('5 seconds')
          )
        ),
    }),
  view: (h, model) => {
    const { checklist, compact, editable, highContrast, todayIso, weekStartIso } = h.props
    const dates = checklistWeekDates(weekStartIso, checklist.schedule)
    const weekLabel = `Week of ${formatDayLong(weekStartIso)}`

    return h.article
      .class('checklist-card', compact && 'checklist-card-compact flex flex-col gap-2 p-3')
      .attr('data-high-contrast', highContrast ? 'true' : undefined)
      .children(
        h.header
          .class('checklist-header')
          .children(
            h.div
              .class('min-w-0 flex-1')
              .children(
                h.h3.class('checklist-title', compact && 'text-base font-bold').children(checklist.title),
                Str.isNonEmpty(checklist.subtitle) &&
                  h.p.class('checklist-subtitle', compact && 'text-xs').children(checklist.subtitle)
              ),
            !compact && h.span.class('checklist-week').children(weekLabel),
            editable &&
              h.button
                .attr('type', 'button')
                .attr('aria-label', `Edit ${checklist.title}`)
                .class('touch-target rounded-lg border border-[#E7E2D8] px-3 text-sm font-semibold hover:bg-[#F3EFE8]')
                .on('click', Message.EditRequested())
                .children('Edit')
          ),
        model.writeFailed &&
          h.p.class('checklist-status').attr('role', 'alert').children('Could not save the check. Tap again to retry.'),
        Match.valueTags(h.queries.week, {
          Initial: () => h.p.class('checklist-status').attr('role', 'status').children('Loading checks…'),
          Failure: () => h.p.class('checklist-status').attr('role', 'status').children('Could not load checks.'),
          Success: ({ value: week }) =>
            Arr.isReadonlyArrayEmpty(checklist.items)
              ? h.p.class('checklist-status').children('No reminders in this checklist.')
              : h.div.class('checklist-scroll').children(
                  h.table
                    .class('checklist-grid')
                    .attr('aria-label', `${checklist.title}, ${weekLabel}`)
                    .children(
                      h.thead.children(
                        h.tr.children(
                          h.th.attr('scope', 'col').class('checklist-item').children('Reminder'),
                          Arr.map(dates, (dateIso) =>
                            h.th
                              .key(dateIso)
                              .attr('scope', 'col')
                              .attr('aria-current', dateIso === todayIso ? 'date' : undefined)
                              .attr('data-today', dateIso === todayIso ? 'true' : undefined)
                              .class('checklist-day')
                              .children(formatDayShort(dateIso).weekday)
                          )
                        )
                      ),
                      h.tbody.children(
                        Arr.map(checklist.items, (item, index) =>
                          h.tr.key(item.id).children(
                            h.th
                              .attr('scope', 'row')
                              .class('checklist-item')
                              .children(h.span.class('checklist-number').children(`${String(index + 1)}.`), item.label),
                            Arr.map(dates, (dateIso) => {
                              const checked = isChecklistCellChecked({ week, itemId: item.id, dateIso })
                              const pending = h.isRunning(ToggleChecklistCheckCommand, { itemId: item.id, dateIso })
                              return h.td
                                .key(dateIso)
                                .attr('data-today', dateIso === todayIso ? 'true' : undefined)
                                .children(
                                  h.button
                                    .attr('type', 'button')
                                    .attr('aria-label', `${item.label}, ${formatDayLong(dateIso)}`)
                                    .attr('aria-pressed', checked ? 'true' : 'false')
                                    .class(
                                      compact
                                        ? 'checklist-cell min-h-[32px] min-w-[32px]'
                                        : 'checklist-cell touch-target'
                                    )
                                    .disabled(pending)
                                    .on('click', Message.TappedCell({ itemId: item.id, dateIso, checked: !checked }))
                                    .children(
                                      h.span
                                        .class('checklist-mark')
                                        .attr('aria-hidden', 'true')
                                        .children(checked ? '✓' : '')
                                    )
                                )
                            })
                          )
                        )
                      )
                    )
                ),
        })
      )
  },
})
