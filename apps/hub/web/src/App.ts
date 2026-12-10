import { Command, Head, Router, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlHead } from '@effect/ui/html'
import {
  ApplyTheme,
  BrowserThemeChange,
  SuiteThemeSettings,
  ThemePreference,
  ThemeState,
  resolvePaletteTheme,
  resolveTheme,
  systemThemeSubscription,
} from '@garage/theme'
import * as Clock from 'effect/Clock'
import * as Duration from 'effect/Duration'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { GetBootstrap } from './api.js'
import { isoDateForTimezone } from './calendar-math.js'
import { hubUpdatesSubscription, InvalidateHubQueries } from './live-sync.js'
import { BoardPage } from './pages/BoardPage.js'
import { CalendarPage } from './pages/CalendarPage.js'
import { HomePage } from './pages/HomePage.js'
import { RemindersPage } from './pages/RemindersPage.js'
import { SettingsPage } from './pages/SettingsPage.js'
import { AppRoute } from './routes.js'
import { defaultHubSettings, HubChangeEvent, HubSettings } from './rpc.js'

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  HubUpdated: { event: HubChangeEvent },
  ThemePreferenceChanged: { preference: ThemePreference },
  BrowserThemeChanged: { change: BrowserThemeChange },
  ClockTicked: { nowMs: Schema.Finite },
  SettingsLoaded: { settings: HubSettings },
  AwaitingSettings: {},
})

const applyTheme = (state: ThemeState, settings: SuiteThemeSettings, save = false, cache = false) =>
  ApplyTheme.make({ state, settings, save, cache }).pipe(Command.asNoop)

const onThemePreferenceChanged = ({ preference }: { readonly preference: ThemePreference }) =>
  AppMessage.ThemePreferenceChanged({ preference })

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI host consumes this component in the framework's native form.
export const App = Html.component({
  name: 'App',
  props: Schema.Struct({
    route: AppRoute,
    offsetMinutes: Schema.Finite,
    initialNowMs: Schema.Finite,
    initialTheme: Schema.optionalKey(ThemeState),
    initialPalette: Schema.optionalKey(SuiteThemeSettings),
  }),
  model: Schema.Struct({
    route: AppRoute,
    theme: ThemeState,
    settings: HubSettings,
    nowMs: Schema.Finite,
  }),
  message: AppMessage,
  queries: {
    bootstrap: {
      query: GetBootstrap,
      args: () => ({}),
      onChange: (result) =>
        Predicate.isTagged(result, 'Success')
          ? AppMessage.SettingsLoaded({ settings: result.value.settings })
          : AppMessage.AwaitingSettings(),
    },
  },
}).make({
  init: ($) => {
    const theme = $.props.initialTheme ?? { preference: 'system', systemDark: false }
    const settings = { ...defaultHubSettings, ...$.props.initialPalette }
    return $.set({ route: $.props.route, theme, settings, nowMs: $.props.initialNowMs }).run(
      applyTheme(theme, settings)
    )
  },
  update: ($, message) =>
    AppMessage.match(message, {
      ChangedRoute: ({ route }) => $.evolve({ route }),
      ThemePreferenceChanged: ({ preference }) => {
        const theme = { ...$.model.theme, preference }
        return $.evolve({ theme }).run(applyTheme(theme, $.model.settings, true))
      },
      BrowserThemeChanged: ({ change }) => {
        const theme = Match.valueTags(change, {
          SystemChanged: ({ systemDark }) => ({ ...$.model.theme, systemDark }),
          PreferenceChanged: ({ preference }) => ({ ...$.model.theme, preference }),
          PaletteChanged: () => $.model.theme,
        })
        const settings = Predicate.isTagged(change, 'PaletteChanged')
          ? { ...$.model.settings, ...change.settings }
          : $.model.settings
        return $.evolve({ theme, settings }).run(applyTheme(theme, settings))
      },
      ClockTicked: ({ nowMs }) => $.evolve({ nowMs }),
      SettingsLoaded: ({ settings }) => $.evolve({ settings }).run(applyTheme($.model.theme, settings, false, true)),
      AwaitingSettings: () => $.model,
      HubUpdated: ({ event }) =>
        $.set($.model).run(InvalidateHubQueries.make({ scope: event.scope }).pipe(Command.asNoop)),
    }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    hubUpdatesSubscription((event) => AppMessage.HubUpdated({ event })),
    systemThemeSubscription('hub-theme')((change) => AppMessage.BrowserThemeChanged({ change })),
    Subscription.make(
      'household-clock',
      Stream.tick(Duration.seconds(15)).pipe(
        Stream.drop(1),
        Stream.mapEffect(() => Clock.currentTimeMillis),
        Stream.map((nowMs) => AppMessage.ClockTicked({ nowMs }))
      )
    ),
  ],
  head: () => [Head.titleTemplate((title) => `${title} · Hub`), HtmlHead.lang('en')],
  view: (h, model) => {
    const { preference } = model.theme
    const settings = model.settings
    const effectiveTheme = resolvePaletteTheme({ theme: resolveTheme(model.theme), settings })
    const { timezone, clockFormat } = settings
    const { offsetMinutes } = h.props
    const todayIso = isoDateForTimezone({ timezone, epochMs: model.nowMs, fallbackOffsetMinutes: offsetMinutes })
    return Match.valueTags(model.route, {
      Home: () =>
        HomePage(h, {
          props: {
            todayIso,
            offsetMinutes,
            timezone,
            clockFormat,
            preference,
            effectiveTheme,
          },
          onEmit: onThemePreferenceChanged,
        }),
      Calendar: ({ search }) =>
        CalendarPage(h, {
          props: {
            todayIso,
            offsetMinutes,
            timezone,
            clockFormat,
            view: search.view,
            dateParam: Option.fromNullishOr(search.date),
            preference,
            effectiveTheme,
          },
          onEmit: onThemePreferenceChanged,
        }),
      Reminders: () => RemindersPage(h, { props: { todayIso, preference }, onEmit: onThemePreferenceChanged }),
      Board: () =>
        BoardPage(h, {
          props: {
            nowMs: model.nowMs,
            todayIso,
            offsetMinutes,
            timezone,
            effectiveTheme,
          },
        }),
      Settings: ({ search }) =>
        SettingsPage(h, {
          props: {
            preference,
            effectiveTheme: resolveTheme(model.theme),
            googleConnected: search.google === 'connected',
          },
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
