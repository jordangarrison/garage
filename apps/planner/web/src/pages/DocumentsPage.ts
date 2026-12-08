import type { Html } from '@effect/ui/html'
import type { PlannerSnapshot } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Fn from 'effect/Function'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { DocumentPanel } from '../components/DocumentPanel.js'
import { documentsPath } from '../routes.js'
import type { AppRoute } from '../routes.js'

export const DocumentsPage =
  <Msg>(h: Html.H<Msg>) =>
  (
    snapshot: PlannerSnapshot,
    route: ReturnType<typeof AppRoute.Documents>['search'],
    search: string,
    setSearch: (value: string) => Msg,
    newDocument: Msg
  ) => {
    const { projects, docs } = snapshot
    const query = Fn.pipe(search, Str.trim, Str.toLowerCase)
    const matches = Arr.filter(docs, (doc) =>
      Fn.pipe(`${doc.title} ${doc.kind} ${doc.body}`, Str.toLowerCase, Str.includes(query))
    )
    const selected =
      route.doc !== undefined && query === ''
        ? Option.getOrUndefined(Arr.findFirst(docs, (doc) => doc.id === route.doc))
        : Option.getOrUndefined(
            Arr.findFirst(matches, (doc) => doc.id === route.doc).pipe(Option.orElse(() => Arr.head(matches)))
          )
    const panelId = selected?.id ?? (query === '' ? route.doc : undefined)
    const newProjectId = route.new
    const creating = newProjectId !== undefined
    return h.div.class('pad screen').children(
      h.div.class('doc-head').children(
        h.h1.class('screen-title').children('Documents'),
        !creating &&
          h.button.class('edit-button').attr('type', 'button').on('click', newDocument).children('+ New document'),
        !creating &&
          h.label.class('doc-search').children(
            h.span.class('doc-search-glyph').attr('aria-hidden', 'true').children('⌕'),
            h.input
              .attr('type', 'search')
              .attr('aria-label', 'Search notes')
              .attr('placeholder', 'Search notes…')
              .value(search)
              .on('input', ({ value }) => setSearch(value))
          )
      ),
      h.p
        .class('screen-sub')
        .children(
          'First-class, composable. Notes stand alone and snap into projects and pieces — Mikayla’s upfront thinking, collocated with the work.'
        ),
      creating
        ? DocumentPanel(h, {
            key: `create-${newProjectId}`,
            props: {
              newProjectId: Arr.some(projects, (project) => project.id === newProjectId) ? newProjectId : '',
              projects,
            },
          })
        : panelId === undefined
          ? h.p.children(docs.length === 0 ? 'No documents yet.' : 'No documents match this search.')
          : h.div.class('doc-grid').children(
              h.nav
                .class('doc-list')
                .attr('aria-label', 'Documents library')
                .children(
                  ...Arr.map(matches, (doc) => {
                    const active = doc.id === selected?.id
                    const project = Option.getOrUndefined(
                      Arr.findFirst(projects, (entry) => entry.id === doc.projectId)
                    )
                    return h.a
                      .class('doc-item', active && 'doc-item-sel')
                      .attr('href', documentsPath(doc.id))
                      .attr('aria-current', active ? 'page' : undefined)
                      .children(
                        h.span.class('doc-icon').style({ borderColor: project?.color ?? 'var(--muted3)' }),
                        h.div
                          .class('doc-item-body')
                          .children(
                            h.div.class('doc-item-title', active && 'doc-item-title-sel').children(doc.title),
                            h.div.class('doc-item-proj').children(project?.name ?? doc.kind)
                          )
                      )
                  })
                ),
              DocumentPanel(h, {
                key: `document-${panelId}`,
                props: selected === undefined ? { projects } : { projects, doc: selected },
              })
            )
    )
  }
