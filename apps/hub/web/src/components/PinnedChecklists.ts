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
    compact: Schema.Boolean,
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
    const { compact, todayIso, highContrast, showManageLink } = h.props
    const weekStartIso = mondayOfWeek(todayIso)
    const manageLink = h.a
      .attr('href', AppRoute.print(AppRoute.Reminders()))
      .class('touch-target inline-flex items-center rounded-lg px-3 text-sm font-medium hover:bg-[#F3EFE8]')
      .children('Manage all')
    const cards = Match.valueTags(h.queries.checklists, {
      Initial: () => h.p.attr('role', 'status').children('Loading reminders…'),
      Failure: () => h.p.attr('role', 'status').children('Could not load reminders.'),
      Success: ({ value }) => {
        const pinned = Arr.filter(value, (checklist) => checklist.pinnedToBoard)
        if (Arr.isArrayEmpty(pinned)) {
          return showManageLink ? h.p.children('Pin a checklist to see it here.') : undefined
        }
        const cardNodes = Arr.map(pinned, (checklist) =>
          ChecklistCard(h, {
            key: checklist.id,
            props: { checklist, weekStartIso, todayIso, highContrast, editable: false, compact },
          })
        )
        if (!compact) {
          return cardNodes
        }
        return h.div
          .class(Arr.length(pinned) > 1 ? 'grid grid-cols-1 gap-3 xl:grid-cols-2' : 'grid grid-cols-1 gap-3')
          .children(cardNodes)
      },
    })
    if (cards === undefined) {
      return h.div.class('contents').children()
    }

    const heading =
      compact && !showManageLink
        ? undefined
        : h.div
            .class(compact ? 'flex justify-end' : 'flex items-center justify-between gap-3')
            .children(
              compact
                ? undefined
                : h.h2.class('text-xl font-bold tracking-tight sm:text-2xl').children('Daily Reminders'),
              showManageLink ? manageLink : undefined
            )

    return h.section
      .class('flex min-w-0 flex-col', compact ? 'gap-2' : 'gap-3')
      .attr('aria-label', 'Daily reminders')
      .children(heading, cards)
  },
})
