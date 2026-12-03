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
import { ApplyTheme, ThemePreference, ThemeState, resolveTheme, systemThemeSubscription } from './theme.js'

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  HubUpdated: { event: HubChangeEvent },
  ThemePreferenceChanged: { preference: ThemePreference },
  SystemThemeChanged: { systemDark: Schema.Boolean },
})

const onThemePreferenceChanged = ({ preference }: { readonly preference: typeof ThemePreference.Type }) =>
  AppMessage.ThemePreferenceChanged({ preference })

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI host consumes this component in the framework's native form.
export const App = Html.component({
  name: 'App',
  props: Schema.Struct({
    route: AppRoute,
    todayIso: Schema.String,
    offsetMinutes: Schema.Finite,
    initialNowMs: Schema.Finite,
    initialTheme: Schema.optionalKey(ThemeState),
  }),
  model: Schema.Struct({
    route: AppRoute,
    theme: ThemeState,
  }),
  message: AppMessage,
}).make({
  init: ($) => {
    const theme = $.props.initialTheme ?? { preference: 'system', systemDark: false }
    return $.set({ route: $.props.route, theme }).run(
      ApplyTheme.make({ theme: resolveTheme(theme) }).pipe(Command.asNoop)
    )
  },
  update: ($, message) =>
    AppMessage.match(message, {
      ChangedRoute: ({ route }) => $.evolve({ route }),
      ThemePreferenceChanged: ({ preference }) => {
        const theme = { ...$.model.theme, preference }
        return $.evolve({ theme }).run(
          ApplyTheme.make({ theme: resolveTheme(theme), save: preference }).pipe(Command.asNoop)
        )
      },
      SystemThemeChanged: ({ systemDark }) => {
        const theme = { ...$.model.theme, systemDark }
        const step = $.evolve({ theme })
        return theme.preference === 'system'
          ? step.run(ApplyTheme.make({ theme: resolveTheme(theme) }).pipe(Command.asNoop))
          : step
      },
      HubUpdated: ({ event }) =>
        $.set($.model).run(InvalidateHubQueries.make({ scope: event.scope }).pipe(Command.asNoop)),
    }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    hubUpdatesSubscription((event) => AppMessage.HubUpdated({ event })),
    systemThemeSubscription((systemDark) => AppMessage.SystemThemeChanged({ systemDark })),
  ],
  head: () => [Head.titleTemplate((title) => `${title} · Hub`), HtmlHead.lang('en')],
  view: (h, model) => {
    const { preference } = model.theme
    const effectiveTheme = resolveTheme(model.theme)
    return Match.valueTags(model.route, {
      Home: () =>
        HomePage(h, {
          props: {
            todayIso: h.props.todayIso,
            offsetMinutes: h.props.offsetMinutes,
            preference,
            effectiveTheme,
          },
          onEmit: onThemePreferenceChanged,
        }),
      Calendar: ({ search }) =>
        CalendarPage(h, {
          props: {
            todayIso: h.props.todayIso,
            offsetMinutes: h.props.offsetMinutes,
            view: search.view,
            dateParam: Option.fromNullishOr(search.date),
            preference,
            effectiveTheme,
          },
          onEmit: onThemePreferenceChanged,
        }),
      Reminders: () =>
        RemindersPage(h, { props: { todayIso: h.props.todayIso, preference }, onEmit: onThemePreferenceChanged }),
      Board: () =>
        BoardPage(h, {
          props: {
            initialNowMs: h.props.initialNowMs,
            offsetMinutes: h.props.offsetMinutes,
            effectiveTheme,
          },
        }),
      Settings: ({ search }) =>
        SettingsPage(h, {
          props: { preference, effectiveTheme, googleConnected: search.google === 'connected' },
          onEmit: onThemePreferenceChanged,
        }),
      NotFound: () =>
        h.div
          .class('flex min-h-screen items-center justify-center bg-canvas p-6')
          .children(
            h.div
              .class('paper-card flex max-w-md flex-col items-start gap-4 p-6')
              .children(
                h.h1.class('text-xl font-semibold text-ink').children('Page not found'),
                h.p.class('text-sm text-secondary').children('That route does not exist in Hub.'),
                h.a
                  .attr('href', AppRoute.print(AppRoute.Home()))
                  .class(
                    'touch-target inline-flex items-center justify-center rounded-xl bg-action px-5 py-2.5 text-sm font-medium text-on-action'
                  )
                  .children('Return Home')
              )
          ),
    })
  },
})
