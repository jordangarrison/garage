import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { PlannerProject } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { DuplicateProject } from '../api.js'
import { dialog, leaf } from '../view-helpers.js'

const Message = UiSchema.TaggedEnum({
  ChangedProject: { projectId: Schema.String },
  ChangedName: { name: Schema.String },
  Cancel: {},
  Submit: {},
  Failed: { error: Schema.String },
  Saved: { id: Schema.String },
})
const Events = UiSchema.TaggedEnum({ Closed: {}, Duplicated: { id: Schema.String } })

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const DuplicateProjectModal = Html.component({
  name: 'DuplicateProjectModal',
  props: Schema.Struct({ projects: Schema.Array(PlannerProject) }),
  model: Schema.Struct({ projectId: Schema.String, name: Schema.String, saving: Schema.Boolean, error: Schema.String }),
  message: Message,
  events: Events,
}).make({
  init: ($) => ({ projectId: $.props.projects[0]?.id ?? '', name: '', saving: false, error: '' }),
  update: ($, message) =>
    Match.valueTags(message, {
      ChangedProject: ({ projectId }) => $.evolve({ projectId }),
      ChangedName: ({ name }) => $.evolve({ name }),
      Cancel: () => ($.model.saving ? $.model : $.emit(Events.Closed())),
      Saved: ({ id }) => $.emit(Events.Duplicated({ id })),
      Failed: ({ error }) => $.evolve({ saving: false, error }),
      Submit: () => {
        const { projectId, saving } = $.model
        if (saving || projectId === '') {
          return $.model
        }
        const name = Str.trim($.model.name)
        return $.evolve({ saving: true, error: '' }).run(
          DuplicateProject.make(name === '' ? { projectId } : { projectId, name }).pipe(
            Command.match({
              onSuccess: ({ id }) => Message.Saved({ id }),
              onFailure: ({ message: error }) => Message.Failed({ error }),
            })
          )
        )
      },
    }),
  view: (h, model) =>
    dialog(h)(
      'Duplicate a project',
      Message.Cancel(),
      h.div.class('modal').children(
        h.form
          .class('inner')
          .on('submit', Message.Submit(), { preventDefault: true })
          .children(
            h.div.class('mh').children(leaf(h)('var(--olive)'), h.h2.class('mt').children('New — duplicate & tweak')),
            h.label.class('capture-field').children(
              'Project to duplicate',
              h.select
                .value(model.projectId)
                .disabled(model.saving)
                .on('change', ({ value }) => Message.ChangedProject({ projectId: value }))
                .children(...Arr.map(h.props.projects, ({ id, name }) => h.option.attr('value', id).children(name)))
            ),
            h.label.class('capture-field').children(
              'New project name (optional)',
              h.input
                .value(model.name)
                .disabled(model.saving)
                .on('input', ({ value }) => Message.ChangedName({ name: value }))
            ),
            model.error !== '' && h.p.class('form-error').attr('role', 'alert').children(model.error),
            h.div.class('actions').children(
              h.button
                .class('btn-primary')
                .attr('type', 'submit')
                .disabled(model.saving || model.projectId === '')
                .children(model.saving ? 'Duplicating…' : 'Duplicate project'),
              h.button
                .class('btn-ghost')
                .attr('type', 'button')
                .disabled(model.saving)
                .on('click', Message.Cancel())
                .children('Cancel')
            )
          )
      )
    ),
})
