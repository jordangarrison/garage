import { Command, Head, Router, UiSchema } from '@effect/ui'
import { Html, HtmlHead, HtmlSubscription } from '@effect/ui/html'
import { AppSwitcher } from '@garage/app-switcher'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { GetSnapshot, SetLeverage } from './api.js'
import { DuplicateProjectModal } from './components/DuplicateProjectModal.js'
import { QuickCaptureModal } from './components/QuickCaptureModal.js'
import { InvalidateSnapshot, plannerUpdates } from './live-sync.js'
import { DocumentsPage } from './pages/DocumentsPage.js'
import { HomePage } from './pages/HomePage.js'
import { MoneyPage } from './pages/MoneyPage.js'
import { ProjectDetailPage } from './pages/ProjectDetailPage.js'
import { ProjectsPage } from './pages/ProjectsPage.js'
import { TimePage } from './pages/TimePage.js'
import { AppRoute } from './routes.js'
import { ApplyTheme, systemTheme, themePresentation, ThemeState } from './theme.js'
import { leaf } from './view-helpers.js'

const Message = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ChangedSystemTheme: { systemDark: Schema.Boolean },
  CycleTheme: {},
  Refresh: {},
  OpenCapture: {},
  CloseCapture: {},
  OpenDuplicate: {},
  CloseDuplicate: {},
  Duplicated: { id: Schema.String },
  OpenPiece: { projectId: Schema.String, pieceId: Schema.String },
  ClosePiece: { projectId: Schema.String },
  SetLeverage: { spread: Schema.Boolean },
  NewDocument: { projectId: Schema.String },
  ChangedSearch: { search: Schema.String },
  WriteSucceeded: {},
  WriteFailed: { error: Schema.String },
})

const links = [
  { route: AppRoute.Home(), label: 'Home' },
  { route: AppRoute.Projects(), label: 'Projects' },
  { route: AppRoute.Money(), label: 'Money' },
  { route: AppRoute.Time(), label: 'Time' },
  { route: AppRoute.Documents({ search: {} }), label: 'Documents' },
]

const user = <Msg>(h: Html.H<Msg>, name: string, initial: string, color: string, own = false) =>
  h.div
    .class('user', !own && 'them')
    .children(
      h.span.class('avatar').style({ background: color }).attr('aria-hidden', 'true').children(initial),
      h.span.class('nm').children(name),
      own && h.span.class('tag-you').children('YOU')
    )

const sectionName = (route: AppRoute) => (Predicate.isTagged(route, 'Project') ? 'Projects' : route._tag)
const finishWrite = Command.match({
  onSuccess: () => Message.WriteSucceeded(),
  onFailure: ({ message: error }: { readonly message: string }) => Message.WriteFailed({ error }),
})

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI host consumes this component in the framework's native form.
export const App = Html.component({
  name: 'PlannerApp',
  props: Schema.Struct({ route: AppRoute, nowMs: Schema.Finite, initialTheme: Schema.optionalKey(ThemeState) }),
  model: Schema.Struct({
    route: AppRoute,
    theme: ThemeState,
    capture: Schema.Boolean,
    duplicate: Schema.Boolean,
    search: Schema.String,
    error: Schema.String,
  }),
  message: Message,
  queries: { snapshot: { query: GetSnapshot, args: () => ({}) } },
}).make({
  init: ($) => {
    const theme = $.props.initialTheme ?? { preference: 'system', systemDark: false }
    return $.set({ route: $.props.route, theme, capture: false, duplicate: false, search: '', error: '' }).run(
      ApplyTheme.make({ state: theme, save: false }).pipe(Command.asNoop)
    )
  },
  update: ($, message) =>
    Match.valueTags(message, {
      ChangedRoute: ({ route }) =>
        $.evolve({
          route,
          duplicate: false,
          search:
            Predicate.isTagged(route, 'Documents') && route.search.doc === undefined && route.search.new === undefined
              ? $.model.search
              : '',
          error: '',
        }),
      ChangedSystemTheme: ({ systemDark }) => {
        const theme = { ...$.model.theme, systemDark }
        return $.evolve({ theme }).run(ApplyTheme.make({ state: theme, save: false }).pipe(Command.asNoop))
      },
      CycleTheme: () => {
        const theme = { ...$.model.theme, preference: themePresentation[$.model.theme.preference].next }
        return $.evolve({ theme }).run(ApplyTheme.make({ state: theme, save: true }).pipe(Command.asNoop))
      },
      Refresh: () => $.set($.model).run(InvalidateSnapshot.make({}).pipe(Command.asNoop)),
      OpenCapture: () => ($.model.duplicate ? $.model : $.evolve({ capture: true })),
      CloseCapture: () => $.evolve({ capture: false }),
      OpenDuplicate: () => $.evolve({ duplicate: true }),
      CloseDuplicate: () => $.evolve({ duplicate: false }),
      Duplicated: ({ id }) =>
        $.evolve({ duplicate: false }).run(
          Router.push(AppRoute, AppRoute.Project({ params: { id }, search: {} })).pipe(Command.asNoop)
        ),
      OpenPiece: ({ projectId, pieceId }) =>
        $.set($.model).run(
          Router.push(AppRoute, AppRoute.Project({ params: { id: projectId }, search: { piece: pieceId } })).pipe(
            Command.asNoop
          )
        ),
      ClosePiece: ({ projectId }) =>
        $.set($.model).run(
          Router.replace(AppRoute, AppRoute.Project({ params: { id: projectId }, search: {} })).pipe(Command.asNoop)
        ),
      SetLeverage: ({ spread }) => $.evolve({ error: '' }).run(SetLeverage.make({ spread }).pipe(finishWrite)),
      NewDocument: ({ projectId }) =>
        $.set($.model).run(
          Router.push(AppRoute, AppRoute.Documents({ search: { new: projectId } })).pipe(Command.asNoop)
        ),
      ChangedSearch: ({ search }) => $.evolve({ search }),
      WriteSucceeded: () => $.model,
      WriteFailed: ({ error }) => $.evolve({ error }),
    }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => Message.ChangedRoute({ route })),
    plannerUpdates(Message.Refresh()),
    systemTheme((systemDark) => Message.ChangedSystemTheme({ systemDark })),
    HtmlSubscription.shortcuts([
      { key: 'n', mod: true, shift: false, whileTyping: true, message: Message.OpenCapture() },
    ]),
  ],
  head: ({ model: { route } }) => [
    Head.title(`${sectionName(route) === 'NotFound' ? 'Page not found' : sectionName(route)} · Planner`),
    HtmlHead.lang('en'),
  ],
  view: (h, model) => {
    const { route, theme } = model
    const result = h.queries.snapshot
    const snapshot = Match.valueTags(result, {
      Success: ({ value }) => value,
      Failure: ({ previousSuccess }) => Option.getOrUndefined(previousSuccess)?.value,
      Initial: () => undefined,
    })
    const onOpenPiece = (projectId: string, pieceId: string) => Message.OpenPiece({ projectId, pieceId })
    const active = sectionName(route)
    const { glyph, label, next } = themePresentation[theme.preference]
    const themeButton = (mobile: boolean) =>
      h.button
        .class(mobile ? 'theme-toggle-m' : 'theme-toggle')
        .attr('type', 'button')
        .attr('aria-label', `Theme: ${label}. Switch to ${themePresentation[next].label}`)
        .on('click', Message.CycleTheme())
        .children(mobile ? glyph : `${glyph}  ${theme.preference === 'system' ? 'Auto' : label}`)
    const navLink = ({ route: target, label: title }: (typeof links)[number], mobile = false) =>
      h.a
        .class(mobile ? 'bnav-item' : 'nav-item', target._tag === active && 'active')
        .attr('href', AppRoute.print(target))
        .attr('aria-current', target._tag === active ? 'page' : undefined)
        .children(
          h.span.class(mobile ? 'bnav-dot' : 'bar'),
          mobile ? h.span.class('bnav-label').children(title === 'Documents' ? 'Docs' : title) : title
        )
    const fab = h.button
      .class('fab')
      .attr('type', 'button')
      .attr('aria-label', 'Quick capture')
      .on('click', Message.OpenCapture())
      .children('+')
    const content = Predicate.isTagged(route, 'NotFound')
      ? h.div
          .class('pad screen')
          .children(
            h.h1.class('screen-title').children('Page not found'),
            h.a.attr('href', AppRoute.print(AppRoute.Home())).children('← Home')
          )
      : snapshot === undefined
        ? h.div
            .class('placeholder')
            .children(
              Predicate.isTagged(result, 'Failure')
                ? h.div
                    .attr('role', 'alert')
                    .children(
                      h.p.class('pt').children('Planner could not load'),
                      h.button
                        .class('btn-ghost')
                        .attr('type', 'button')
                        .on('click', Message.Refresh())
                        .children('Try again')
                    )
                : h.p.attr('role', 'status').children('Loading Planner…')
            )
        : Match.valueTags(route, {
            Home: () => HomePage(h)(snapshot, h.props.nowMs, Message.OpenCapture(), onOpenPiece),
            Projects: () => ProjectsPage(h)(snapshot.projects, Message.OpenDuplicate()),
            Project: ({ params, search }) =>
              ProjectDetailPage(h)(
                Arr.findFirst(snapshot.projects, (project) => project.id === params.id),
                snapshot.docs,
                Option.fromNullishOr(search.piece),
                Message.ClosePiece({ projectId: params.id }),
                Message.NewDocument({ projectId: params.id })
              ),
            Money: () =>
              MoneyPage(h)(
                snapshot.money,
                snapshot.projects,
                (spread) => Message.SetLeverage({ spread }),
                h.isRunning(SetLeverage)
              ),
            Time: () => TimePage(h)(snapshot, onOpenPiece),
            Documents: ({ search }) =>
              DocumentsPage(h)(
                snapshot,
                search,
                model.search,
                (value) => Message.ChangedSearch({ search: value }),
                Message.NewDocument({ projectId: '' })
              ),
          })
    return h.div.class('window').children(
      h.aside.class('sidebar').children(
        h.div
          .class('sidebar-brand')
          .children(
            AppSwitcher(h, { key: 'desktop', props: { active: 'planner', panelId: 'planner-app-switcher' } }),
            h.a
              .class('brand')
              .attr('href', AppRoute.print(AppRoute.Home()))
              .children(leaf(h)('var(--olive)'), h.span.class('name').children('Planner'))
          ),
        h.button
          .class('qc-btn')
          .attr('type', 'button')
          .on('click', Message.OpenCapture())
          .children(h.span.class('plus').attr('aria-hidden', 'true').children('+'), 'Quick capture'),
        h.nav
          .class('nav')
          .attr('aria-label', 'Primary')
          .children(...Arr.map(links, (entry) => navLink(entry))),
        h.div.class('spacer'),
        themeButton(false),
        h.div.class('users').children(user(h, 'Mikayla', 'M', '#76855a', true), user(h, 'Jordan', 'J', '#b87a5a'))
      ),
      h.main
        .class('main')
        .children(
          h.div
            .class('mobile-app-switcher')
            .children(
              AppSwitcher(h, { key: 'mobile', props: { active: 'planner', panelId: 'planner-mobile-app-switcher' } })
            ),
          !Predicate.isTagged(route, 'Money') &&
            h.a.class('money-mobile').attr('href', AppRoute.print(AppRoute.Money())).children('Money →'),
          model.error !== '' && h.p.class('app-error').attr('role', 'alert').children(model.error),
          content
        ),
      h.nav
        .class('bottomnav')
        .attr('aria-label', 'Mobile navigation')
        .children(
          ...Arr.map(links, (entry) => (Predicate.isTagged(entry.route, 'Money') ? fab : navLink(entry, true)))
        ),
      themeButton(true),
      model.capture &&
        snapshot !== undefined &&
        QuickCaptureModal(h, { props: { projects: snapshot.projects }, onEmit: () => Message.CloseCapture() }),
      model.duplicate &&
        snapshot !== undefined &&
        DuplicateProjectModal(h, {
          props: { projects: snapshot.projects },
          onEmit: (event) =>
            Match.valueTags(event, {
              Closed: () => Message.CloseDuplicate(),
              Duplicated: ({ id }) => Message.Duplicated({ id }),
            }),
        })
    )
  },
})
