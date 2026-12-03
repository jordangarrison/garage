import { Html } from '@effect/ui/html'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Schema from 'effect/Schema'

import { ListChecklists } from '../api.js'
import { mondayOfWeek } from '../calendar-math.js'
import { AppRoute } from '../routes.js'
import { ChecklistCard } from './ChecklistCard.js'

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const PinnedChecklists = Html.component({
  name: 'PinnedChecklists',
  props: Schema.Struct({
    todayIso: Schema.String,
    highContrast: Schema.Boolean,
    showManageLink: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    checklists: {
      query: ListChecklists,
      args: () => ({}),
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { todayIso, highContrast, showManageLink } = h.props
    const weekStartIso = mondayOfWeek(todayIso)
    const cards = Match.valueTags(h.queries.checklists, {
      Initial: () => h.p.attr('role', 'status').children('Loading reminders…'),
      Failure: () => h.p.attr('role', 'status').children('Could not load reminders.'),
      Success: ({ value }) => {
        const pinned = Arr.filter(value, (checklist) => checklist.pinnedToBoard)
        if (Arr.isArrayEmpty(pinned)) {
          return showManageLink ? h.p.children('Pin a checklist to see it here.') : undefined
        }
        return Arr.map(pinned, (checklist) =>
          ChecklistCard(h, {
            key: checklist.id,
            props: { checklist, weekStartIso, todayIso, highContrast, editable: false },
          })
        )
      },
    })
    if (cards === undefined) {
      return h.div.class('contents').children()
    }

    return h.section
      .class('flex min-w-0 flex-col gap-3')
      .attr('aria-label', 'Daily reminders')
      .children(
        h.div
          .class('flex items-center justify-between gap-3')
          .children(
            h.h2.class('text-xl font-bold tracking-tight sm:text-2xl').children('Daily Reminders'),
            showManageLink &&
              h.a
                .attr('href', AppRoute.print(AppRoute.Reminders()))
                .class('touch-target inline-flex items-center rounded-lg px-3 text-sm font-medium hover:bg-[#F3EFE8]')
                .children('Manage all')
          ),
        cards
      )
  },
})
