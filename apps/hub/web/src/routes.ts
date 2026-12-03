import { Route } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

export const CalendarViewMode = Schema.Literals(['week', 'month', 'day'])
export type CalendarViewMode = typeof CalendarViewMode.Type

const defaultCalendarView: CalendarViewMode = 'week'

export const AppRoute = Route.union({
  Home: Route.make('/'),
  Calendar: Route.make('/calendar', {
    search: {
      view: CalendarViewMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed(defaultCalendarView))),
      date: Schema.optional(Schema.String),
    },
  }),
  Reminders: Route.make('/reminders'),
  Board: Route.make('/board'),
  Settings: Route.make('/settings', { search: { google: Schema.optional(Schema.String) } }),
  NotFound: Route.make('/*'),
})

export type AppRoute = typeof AppRoute.Type
