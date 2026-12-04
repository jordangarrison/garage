import { Command, Subscription } from '@effect/ui'
import * as Effect from 'effect/Effect'
import * as Match from 'effect/Match'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import {
  BootstrapTag,
  CalendarEventsTag,
  CalendarSourcesTag,
  ChecklistWeekTag,
  ChecklistsTag,
  DayNotesTag,
  HubApi,
} from './api.js'
import { HubChangeEvent } from './rpc.js'

export class InvalidateHubQueries extends Command.Service<InvalidateHubQueries>()('hub/InvalidateQueries', {
  args: { scope: HubChangeEvent.fields.scope },
  success: Schema.Void,
  mode: 'queue',
  invalidates: ({ scope }) =>
    Match.value(scope).pipe(
      Match.when('calendar', () => [CalendarEventsTag, CalendarSourcesTag]),
      Match.when('dayNote', () => [DayNotesTag]),
      Match.when('checklists', () => [ChecklistsTag, ChecklistWeekTag]),
      Match.when('household', () => [BootstrapTag]),
      Match.exhaustive
    ),
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

export const hubUpdatesSubscription = <Message>(toMessage: (event: typeof HubChangeEvent.Type) => Message) =>
  Subscription.make(
    'hub/updates',
    Stream.unwrap(Effect.map(HubApi, (api) => api.subscribeUpdates)).pipe(
      // RPC reconnects its socket, but it does not replay an interrupted stream request.
      Stream.catch(() => Stream.empty),
      Stream.repeat(Schedule.spaced('1 second')),
      Stream.map(toMessage)
    )
  )
