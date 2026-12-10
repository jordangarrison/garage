import { Head, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Checklist } from '@garage/checklists'
import { ThemePreference } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { GetBootstrap, ListChecklists } from '../api.js'
import { addDaysIso, formatDayLong, mondayOfWeek } from '../calendar-math.js'
import { renderAppShell } from '../components/AppShell.js'
import { ChecklistCard } from '../components/ChecklistCard.js'
import { ChecklistEditor } from '../components/ChecklistEditor.js'
import { ThemeEvents } from '../theme.js'

const Message = UiSchema.TaggedEnum({
  AppearanceChanged: { preference: ThemePreference },
  ChangedWeek: { weekStartIso: Schema.String },
  OpenedEditor: { checklist: Schema.Option(Checklist) },
  ClosedEditor: {},
})

const weekButtonClass =
  'touch-target rounded-lg border border-rule-strong bg-paper px-3 text-sm font-medium hover:bg-surface disabled:opacity-60'

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const RemindersPage = Html.component({
  name: 'RemindersPage',
  props: Schema.Struct({ todayIso: Schema.String, preference: ThemePreference }),
  model: Schema.Struct({
    weekStartIso: Schema.String,
    editor: Schema.Option(Schema.Struct({ checklist: Schema.Option(Checklist) })),
  }),
  message: Message,
  events: ThemeEvents,
  queries: {
    bootstrap: { query: GetBootstrap, args: () => ({}) },
    checklists: { query: ListChecklists, args: () => ({}) },
  },
}).make({
  init: ($) => ({ weekStartIso: mondayOfWeek($.props.todayIso), editor: Option.none() }),
  update: ($, message) =>
    Message.match(message, {
      AppearanceChanged: ({ preference }) => $.emit(ThemeEvents.PreferenceChanged({ preference })),
      ChangedWeek: ({ weekStartIso }) => $.evolve({ weekStartIso }),
      OpenedEditor: ({ checklist }) => $.evolve({ editor: Option.some({ checklist }) }),
      ClosedEditor: () => $.evolve({ editor: Option.none() }),
    }),
  head: () => [Head.title('Reminders')],
  view: (h, model) => {
    const { todayIso } = h.props
    const { weekStartIso } = model
    const currentWeekIso = mondayOfWeek(todayIso)
    const content = h.div.class('mx-auto flex max-w-4xl flex-col gap-5').children(
      h.header.class('flex flex-wrap items-start justify-between gap-3').children(
        h.div.children(
          h.h1.class('text-3xl font-bold tracking-tight').children('Daily Reminders'),
          h.p.class('mt-1 text-sm text-secondary').children('Tap a box to mark a reminder done for that day.')
        ),
        h.button
          .attr('type', 'button')
          .class('touch-target rounded-lg bg-action px-4 text-sm font-semibold text-on-action')
          .on('click', Message.OpenedEditor({ checklist: Option.none() }))
          .children('+ New Checklist')
      ),
      h.div.class('flex flex-wrap items-center justify-between gap-3 border-y border-rule-strong py-2.5').children(
        h.h2
          .attr('aria-live', 'polite')
          .class('text-sm font-semibold')
          .children(`Week of ${formatDayLong(weekStartIso)}`),
        h.div
          .attr('role', 'group')
          .attr('aria-label', 'Choose checklist week')
          .class('flex flex-wrap gap-2')
          .children(
            h.button
              .attr('type', 'button')
              .class(weekButtonClass)
              .on('click', Message.ChangedWeek({ weekStartIso: addDaysIso({ dateIso: weekStartIso, deltaDays: -7 }) }))
              .children('Prev Week'),
            h.button
              .attr('type', 'button')
              .class(weekButtonClass)
              .disabled(weekStartIso === currentWeekIso)
              .on('click', Message.ChangedWeek({ weekStartIso: currentWeekIso }))
              .children('This Week'),
            h.button
              .attr('type', 'button')
              .class(weekButtonClass)
              .on('click', Message.ChangedWeek({ weekStartIso: addDaysIso({ dateIso: weekStartIso, deltaDays: 7 }) }))
              .children('Next Week')
          )
      ),
      Match.valueTags(h.queries.checklists, {
        Initial: () => h.p.attr('role', 'status').children('Loading checklists…'),
        Failure: () => h.p.attr('role', 'status').children('Could not load checklists. Try refreshing the page.'),
        Success: ({ value }) =>
          Arr.isReadonlyArrayEmpty(value)
            ? h.p.class('paper-inset p-5 text-sm').children('No checklists yet. Select New Checklist to start one.')
            : Arr.map(value, (checklist) =>
                ChecklistCard(h, {
                  key: checklist.id,
                  props: { checklist, weekStartIso, todayIso, editable: true, highContrast: false, compact: false },
                  onEmit: () => Message.OpenedEditor({ checklist: Option.some(checklist) }),
                })
              ),
      }),
      Option.match(model.editor, {
        onNone: () => undefined,
        onSome: ({ checklist }) => ChecklistEditor(h, { props: { checklist }, onEmit: () => Message.ClosedEditor() }),
      })
    )
    const bootstrap = h.queries.bootstrap
    return renderAppShell({
      h,
      active: 'reminders',
      hubTitle: Predicate.isTagged(bootstrap, 'Success')
        ? Option.some(bootstrap.value.settings.hubTitle)
        : Option.none(),
      subtitle: 'Weekly Checklists',
      preference: h.props.preference,
      changeTheme: (preference) => Message.AppearanceChanged({ preference }),
      content,
    })
  },
})
