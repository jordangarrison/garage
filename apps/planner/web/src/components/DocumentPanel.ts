import { Command, Router, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { PlannerDoc, PlannerDocBlock, PlannerProject } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CreateDoc, DeleteDoc, ToggleDocTodo, UpdateDoc } from '../api.js'
import { AppRoute, documentsPath, projectPath } from '../routes.js'
import { projectPieces, statusDot, statusPill } from '../view-helpers.js'

const DraftField = Schema.Literals(['title', 'kind', 'projectId', 'body', 'bulletLines'])
const Draft = Schema.Struct({
  title: Schema.String,
  kind: Schema.String,
  projectId: Schema.String,
  body: Schema.String,
  bulletLines: Schema.String,
  initialBody: Schema.String,
  initialBulletLines: Schema.String,
})

const Message = UiSchema.TaggedEnum({
  Edit: {},
  Changed: { field: DraftField, value: Schema.String },
  Cancel: {},
  Save: {},
  Delete: {},
  ToggleTodo: { itemId: Schema.String },
  Created: { docId: Schema.String },
  Deleted: {},
  Saved: {},
  Finished: {},
  Failed: { error: Schema.String },
})

const draftFor = (doc?: PlannerDoc, projectId = ''): typeof Draft.Type => {
  const body =
    doc?.body ||
    Arr.join(
      Arr.flatMap(doc?.blocks ?? [], (block) =>
        PlannerDocBlock.guards.paragraph(block) || PlannerDocBlock.guards.heading(block) ? [block.text] : []
      ),
      '\n\n'
    )
  const bulletLines = Arr.join(doc?.bullets ?? [], '\n')
  return {
    title: doc?.title ?? '',
    kind: doc?.kind ?? 'Note',
    projectId: doc?.projectId ?? projectId,
    body,
    bulletLines,
    initialBody: body,
    initialBulletLines: bulletLines,
  }
}

const failed = ({ message: error }: { readonly message: string }) => Message.Failed({ error })

const externalHref = (url: string) => (/^https?:\/\//iu.test(url) ? url : undefined)

const reader = (
  h: Html.H<typeof Message.Type>,
  doc: PlannerDoc,
  projects: ReadonlyArray<PlannerProject>,
  busy: boolean
) => {
  const project = Option.getOrUndefined(Arr.findFirst(projects, (entry) => entry.id === doc.projectId))
  const pairs = projectPieces(projects)
  const blockView = (block: PlannerDocBlock) =>
    Match.valueTags(block, {
      heading: ({ text }) => h.h3.class('doc-heading').children(text),
      paragraph: ({ text }) => h.p.class('doc-para').children(text),
      todo: ({ items }) =>
        h.ul.class('doc-todo').children(
          ...Arr.map(items, (item) =>
            h.li.class('doc-todo-row').children(
              h.button
                .class('doc-box', item.done && 'doc-box-on')
                .attr('type', 'button')
                .attr('aria-label', item.label)
                .attr('aria-pressed', String(item.done))
                .disabled(busy)
                .on('click', Message.ToggleTodo({ itemId: item.id }))
                .children(item.done ? '✓' : ''),
              h.span.class('doc-todo-label', item.done && 'doc-todo-done').children(item.label)
            )
          )
        ),
      link: ({ url, label }) => {
        const href = externalHref(url)
        return href === undefined
          ? h.span.class('doc-link').children(`↗ ${label}`)
          : h.a.class('doc-link').attr('href', href).children(`↗ ${label}`)
      },
      'piece-ref': ({ pieceId }) => {
        const pair = Option.getOrUndefined(Arr.findFirst(pairs, ({ piece }) => piece.id === pieceId))
        return pair === undefined
          ? undefined
          : h.a
              .class('doc-piece')
              .attr('href', projectPath({ id: pair.project.id, piece: pair.piece.id }))
              .children(
                statusDot(h)(pair.piece.status),
                h.div
                  .class('doc-piece-body')
                  .children(
                    h.div.class('doc-piece-kicker').children(`embedded piece · ${pair.project.name}`),
                    h.div.class('doc-piece-name').children(pair.piece.title)
                  ),
                statusPill(h)(pair.piece.status)
              )
      },
    })
  return h.div.children(
    h.div
      .class('doc-meta')
      .children(
        project === undefined ? doc.kind : h.a.attr('href', projectPath({ id: project.id })).children(project.name),
        ` · ${doc.updated}`
      ),
    h.h2.class('doc-title').children(doc.title),
    h.div
      .class('doc-blocks')
      .children(
        ...(doc.blocks.length > 0
          ? Arr.map(doc.blocks, blockView)
          : [
              doc.body.length > 0 && h.p.class('doc-para doc-body').children(doc.body),
              doc.bullets.length > 0 &&
                h.ul.class('doc-para').children(...Arr.map(doc.bullets, (bullet) => h.li.children(bullet))),
            ])
      )
  )
}

const editor = (
  h: Html.H<typeof Message.Type>,
  draft: typeof Draft.Type,
  projects: ReadonlyArray<PlannerProject>,
  busy: boolean,
  doc?: PlannerDoc
) => {
  const changed =
    (field: typeof DraftField.Type) =>
    ({ value }: { readonly value: string }) =>
      Message.Changed({ field, value })
  return h.form
    .class('inline-editor doc-editor')
    .on('submit', Message.Save(), { preventDefault: true })
    .children(
      h.label
        .class('capture-field')
        .children('Title', h.input.value(draft.title).disabled(busy).on('input', changed('title'))),
      h.div.class('inline-editor-fields').children(
        h.label
          .class('capture-field')
          .children('Kind', h.input.value(draft.kind).disabled(busy).on('input', changed('kind'))),
        h.label.class('capture-field').children(
          'Project',
          h.select
            .attr('aria-label', 'Project')
            .value(draft.projectId)
            .disabled(busy)
            .on('change', changed('projectId'))
            .children(
              h.option
                .attr('value', '')
                .selected(draft.projectId === '')
                .children('Standalone'),
              ...Arr.map(projects, ({ id, name }) =>
                h.option
                  .attr('value', id)
                  .selected(draft.projectId === id)
                  .children(name)
              )
            )
        )
      ),
      h.label
        .class('capture-field')
        .children('Body', h.textarea.attr('rows', '7').value(draft.body).disabled(busy).on('input', changed('body'))),
      h.label
        .class('capture-field')
        .children(
          'Bullets (one per line)',
          h.textarea.attr('rows', '4').value(draft.bulletLines).disabled(busy).on('input', changed('bulletLines'))
        ),
      doc !== undefined &&
        doc.blocks.length > 0 &&
        h.p
          .class('fineprint')
          .children('Changing the body or bullets replaces the existing document blocks with plain text.'),
      h.div.class('actions').children(
        h.button
          .class('btn-primary')
          .attr('type', 'submit')
          .disabled(busy)
          .children(doc === undefined ? 'Create document' : 'Save document'),
        doc === undefined
          ? h.a
              .class('btn-ghost')
              .attr('href', busy ? undefined : documentsPath())
              .children('Cancel')
          : h.button
              .class('btn-ghost')
              .attr('type', 'button')
              .disabled(busy)
              .on('click', Message.Cancel())
              .children('Cancel')
      )
    )
}

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const DocumentPanel = Html.component({
  name: 'DocumentPanel',
  props: Schema.Struct({
    doc: Schema.optionalKey(PlannerDoc),
    newProjectId: Schema.optionalKey(Schema.String),
    projects: Schema.Array(PlannerProject),
  }),
  model: Schema.Struct({ draft: Schema.NullOr(Draft), busy: Schema.Boolean, error: Schema.String }),
  message: Message,
}).make({
  init: ($) => ({
    draft: $.props.newProjectId === undefined ? null : draftFor(undefined, $.props.newProjectId),
    busy: false,
    error: '',
  }),
  update: ($, message) => {
    const {
      model,
      props: { doc },
    } = $
    const { draft, busy } = model
    const start = () => $.evolve({ busy: true, error: '' })
    return Match.valueTags(message, {
      Edit: () => (busy || doc === undefined ? model : $.evolve({ draft: draftFor(doc), error: '' })),
      Changed: ({ field, value }) =>
        busy || draft === null ? model : $.evolve({ draft: { ...draft, [field]: value } }),
      Cancel: () => (busy ? model : $.evolve({ draft: null, error: '' })),
      Save: () => {
        if (busy || draft === null) {
          return model
        }
        const title = Str.trim(draft.title)
        if (title === '') {
          return $.evolve({ error: 'Give the document a title.' })
        }
        const { kind, projectId, body, bulletLines } = draft
        const bullets = Arr.filter(Arr.map(Str.split(bulletLines, '\n'), Str.trim), Str.isNonEmpty)
        if (doc === undefined) {
          const text = { title, kind, body, bullets }
          return start().run(
            CreateDoc.make(projectId === '' ? text : { ...text, projectId }).pipe(
              Command.match({ onSuccess: ({ id: docId }) => Message.Created({ docId }), onFailure: failed }),
              Command.afterRefetch('5 seconds')
            )
          )
        }
        const textChanged = body !== draft.initialBody || bulletLines !== draft.initialBulletLines
        const metadata = { docId: doc.id, title, kind, projectId: projectId || null }
        return start().run(
          UpdateDoc.make(textChanged ? { ...metadata, body, bullets, blocks: [] } : metadata).pipe(
            Command.match({ onSuccess: () => Message.Saved(), onFailure: failed }),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      Delete: () =>
        busy || doc === undefined
          ? model
          : start().run(
              DeleteDoc.make({ docId: doc.id }).pipe(
                Command.match({ onSuccess: () => Message.Deleted(), onFailure: failed }),
                Command.afterRefetch('5 seconds')
              )
            ),
      ToggleTodo: ({ itemId }) =>
        busy || doc === undefined
          ? model
          : start().run(
              ToggleDocTodo.make({ docId: doc.id, itemId }).pipe(
                Command.match({ onSuccess: () => Message.Finished(), onFailure: failed }),
                Command.afterRefetch('5 seconds')
              )
            ),
      Created: ({ docId }) =>
        $.set(model).run(Router.replace(AppRoute, AppRoute.Documents({ search: { doc: docId } })).pipe(Command.asNoop)),
      Deleted: () =>
        $.set(model).run(Router.replace(AppRoute, AppRoute.Documents({ search: {} })).pipe(Command.asNoop)),
      Saved: () => $.evolve({ busy: false, draft: null }),
      Finished: () => $.evolve({ busy: false }),
      Failed: ({ error }) => $.evolve({ busy: false, error }),
    })
  },
  view: (h, { draft, busy, error }) => {
    const { doc, projects } = h.props
    return h.article
      .class('card doc-reader')
      .children(
        error !== '' && h.p.class('form-error').attr('role', 'alert').children(error),
        draft !== null
          ? h.div.children(
              h.h2.class('doc-title').children(doc === undefined ? 'New document' : 'Edit document'),
              editor(h, draft, projects, busy, doc)
            )
          : doc === undefined
            ? h.p.children('Document not found.')
            : h.div.children(
                h.div
                  .class('edit-actions doc-tools')
                  .children(
                    h.button
                      .class('edit-button')
                      .attr('type', 'button')
                      .attr('aria-label', 'Edit document')
                      .disabled(busy)
                      .on('click', Message.Edit())
                      .children('Edit'),
                    h.button
                      .class('edit-button edit-danger')
                      .attr('type', 'button')
                      .attr('aria-label', 'Delete document')
                      .disabled(busy)
                      .on('click', Message.Delete())
                      .children('Delete')
                  ),
                reader(h, doc, projects, busy)
              )
      )
  },
})
