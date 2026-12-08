import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effort, effortLabel, PlannerProject } from '@garage/planner'
import type { QuickCaptureWrite } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CapturePiece } from '../api.js'
import { dialog, leaf } from '../view-helpers.js'

const Message = UiSchema.TaggedEnum({
  ChangedTitle: { title: Schema.String },
  ChangedProject: { projectId: Schema.String },
  ChangedEffort: { effort: Effort },
  ChangedCost: { cost: Schema.String },
  ChangedGate: { gate: Schema.String },
  ChangedSchedule: { schedule: Schema.String },
  Submit: {},
  Saved: {},
  Cancel: {},
  Failed: { error: Schema.String },
})
const Events = UiSchema.TaggedEnum({ Closed: {} })
interface CaptureDetails {
  projectId?: string
  cost?: number
  gate?: string
  schedule?: string
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const QuickCaptureModal = Html.component({
  name: 'QuickCaptureModal',
  props: Schema.Struct({ projects: Schema.Array(PlannerProject) }),
  model: Schema.Struct({
    title: Schema.String,
    projectId: Schema.optionalKey(Schema.String),
    effort: Effort,
    cost: Schema.String,
    gate: Schema.String,
    schedule: Schema.String,
    saving: Schema.Boolean,
    error: Schema.String,
  }),
  message: Message,
  events: Events,
}).make({
  init: () => ({ title: '', effort: 'small', cost: '', gate: '', schedule: '', saving: false, error: '' }),
  update: ($, message) =>
    Match.valueTags(message, {
      ChangedTitle: ({ title }) => $.evolve({ title }),
      ChangedProject: ({ projectId }) => $.evolve({ projectId }),
      ChangedEffort: ({ effort }) => $.evolve({ effort }),
      ChangedCost: ({ cost }) => $.evolve({ cost }),
      ChangedGate: ({ gate }) => $.evolve({ gate }),
      ChangedSchedule: ({ schedule }) => $.evolve({ schedule }),
      Cancel: () => ($.model.saving ? $.model : $.emit(Events.Closed())),
      Saved: () => $.emit(Events.Closed()),
      Failed: ({ error }) => $.evolve({ saving: false, error }),
      Submit: () => {
        if ($.model.saving) {
          return $.model
        }
        const { title, projectId, effort, cost, gate, schedule } = $.model
        const target = projectId ?? $.props.projects[0]?.id
        const dollars = Str.trim(cost) === '' ? undefined : Number(cost)
        if (Str.trim(title) === '') {
          return $.evolve({ error: 'Give the piece a title.' })
        }
        if (dollars !== undefined && (!Number.isSafeInteger(dollars) || dollars < 0)) {
          return $.evolve({ error: 'Enter a cost in whole dollars, or leave it blank.' })
        }
        const details: CaptureDetails = {}
        if (target !== undefined) {
          details.projectId = target
        }
        if (dollars !== undefined) {
          details.cost = dollars
        }
        if (Str.trim(gate) !== '') {
          details.gate = Str.trim(gate)
        }
        if (Str.trim(schedule) !== '') {
          details.schedule = Str.trim(schedule)
        }
        const payload: QuickCaptureWrite = { title: Str.trim(title), effort, ...details }
        return $.evolve({ saving: true, error: '' }).run(
          CapturePiece.make(payload).pipe(
            Command.match({
              onSuccess: () => Message.Saved(),
              onFailure: ({ message: error }) => Message.Failed({ error }),
            })
          )
        )
      },
    }),
  view: (h, model) => {
    const { projects } = h.props
    const target = model.projectId ?? projects[0]?.id
    const chip = (label: string, selected: boolean, message: typeof Message.Type) =>
      h.button
        .class('chip', selected ? 'chip-active' : 'chip-idle')
        .attr('type', 'button')
        .attr('aria-pressed', String(selected))
        .disabled(model.saving)
        .on('click', message)
        .children(label)
    return dialog(h)(
      'Quick capture',
      Message.Cancel(),
      h.div.class('modal').children(
        h.form
          .class('inner')
          .on('submit', Message.Submit(), { preventDefault: true })
          .children(
            h.div
              .class('mh')
              .children(
                leaf(h)('var(--olive)'),
                h.h2.class('mt').children('Quick capture'),
                h.span.class('mtag').children('no setup needed')
              ),
            h.input
              .class('capture-title')
              .attr('aria-label', 'Title')
              .attr('autofocus', '')
              .attr('placeholder', 'Replace the front-door bed mulch')
              .value(model.title)
              .disabled(model.saving)
              .on('input', ({ value }) => Message.ChangedTitle({ title: value })),
            projects.length > 0 &&
              h.fieldset
                .class('capture-field')
                .children(
                  h.legend.children('Project'),
                  h.div
                    .class('chips')
                    .children(
                      ...Arr.map(projects, ({ id, name }) =>
                        chip(name, target === id, Message.ChangedProject({ projectId: id }))
                      )
                    )
                ),
            h.fieldset
              .class('capture-field')
              .children(
                h.legend.children('Effort'),
                h.div
                  .class('chips')
                  .children(
                    ...Arr.map(Effort.literals, (effort) =>
                      chip(effortLabel(effort), model.effort === effort, Message.ChangedEffort({ effort }))
                    )
                  )
              ),
            h.div.class('capture-fields').children(
              h.label.class('capture-field').children(
                'Cost ($)',
                h.input
                  .attr('type', 'number')
                  .attr('min', '0')
                  .attr('step', '1')
                  .value(model.cost)
                  .disabled(model.saving)
                  .on('input', ({ value }) => Message.ChangedCost({ cost: value }))
              ),
              h.label.class('capture-field').children(
                'Soft gate',
                h.input
                  .value(model.gate)
                  .disabled(model.saving)
                  .on('input', ({ value }) => Message.ChangedGate({ gate: value }))
              ),
              h.label.class('capture-field').children(
                'Schedule',
                h.input
                  .value(model.schedule)
                  .disabled(model.saving)
                  .on('input', ({ value }) => Message.ChangedSchedule({ schedule: value }))
              )
            ),
            model.error !== '' && h.p.class('form-error').attr('role', 'alert').children(model.error),
            h.div.class('actions').children(
              h.button
                .class('btn-primary')
                .attr('type', 'submit')
                .disabled(model.saving)
                .children(model.saving ? 'Capturing…' : 'Capture'),
              h.button
                .class('btn-ghost')
                .attr('type', 'button')
                .disabled(model.saving)
                .on('click', Message.Cancel())
                .children('Cancel')
            ),
            h.p
              .class('fineprint')
              .children(
                target === undefined
                  ? 'It lands in your Inbox as a loose piece.'
                  : 'It lands in the selected project as a loose piece. Refine it anytime.'
              )
          )
      )
    )
  },
})
