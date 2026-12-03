import { Command, Head, Router, UiSchema } from '@effect/ui'
import { Html, HtmlHead } from '@effect/ui/html'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { hubUpdatesSubscription, InvalidateHubQueries } from './live-sync.js'
import { BoardPage } from './pages/BoardPage.js'
import { CalendarPage } from './pages/CalendarPage.js'
import { HomePage } from './pages/HomePage.js'
import { RemindersPage } from './pages/RemindersPage.js'
import { SettingsPage } from './pages/SettingsPage.js'
import { AppRoute } from './routes.js'
import { HubChangeEvent } from './rpc.js'

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  HubUpdated: { event: HubChangeEvent },
})

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI host consumes this component in the framework's native form.
export const App = Html.component({
  name: 'App',
  props: Schema.Struct({
    route: AppRoute,
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
    initialNowMs: Schema.Finite,
  }),
  model: Schema.Struct({
    route: AppRoute,
  }),
  message: AppMessage,
}).make({
  init: ($) => ({ route: $.props.route }),
  update: ($, message) =>
    AppMessage.match(message, {
      ChangedRoute: ({ route }) => ({ route }),
      HubUpdated: ({ event }) =>
        $.set($.model).run(InvalidateHubQueries.make({ scope: event.scope }).pipe(Command.asNoop)),
    }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    hubUpdatesSubscription((event) => AppMessage.HubUpdated({ event })),
  ],
  head: () => [Head.titleTemplate((title) => `${title} · Hub`), HtmlHead.lang('en')],
  view: (h, model) =>
    Match.valueTags(model.route, {
      Home: () =>
        HomePage(h, {
          props: {
            todayIso: h.props.todayIso,
            offsetMinutes: h.props.offsetMinutes,
          },
        }),
      Calendar: ({ search }) =>
        CalendarPage(h, {
          props: {
            todayIso: h.props.todayIso,
            offsetMinutes: h.props.offsetMinutes,
            view: search.view,
            dateParam: Option.fromNullishOr(search.date),
          },
        }),
      Reminders: () => RemindersPage(h, { props: { todayIso: h.props.todayIso } }),
      Board: () =>
        BoardPage(h, {
          props: {
            initialNowMs: h.props.initialNowMs,
            offsetMinutes: h.props.offsetMinutes,
          },
        }),
      Settings: () => SettingsPage(h, { props: {} }),
      NotFound: () =>
        h.div
          .class('flex min-h-screen items-center justify-center bg-[#FAF8F5] p-6')
          .children(
            h.div
              .class('paper-card flex max-w-md flex-col items-start gap-4 p-6')
              .children(
                h.h1.class('text-xl font-semibold text-[#18181B]').children('Page not found'),
                h.p.class('text-sm text-[#52525B]').children('That route does not exist in Hub.'),
                h.a
                  .attr('href', AppRoute.print(AppRoute.Home()))
                  .class(
                    'touch-target inline-flex items-center justify-center rounded-xl bg-[#18181B] px-5 py-2.5 text-sm font-medium text-[#FAF8F5]'
                  )
                  .children('Return Home')
              )
          ),
    }),
})
