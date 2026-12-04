import type { Html } from '@effect/ui/html'
import type { CalendarEvent, CalendarMember } from '@garage/calendar'
import * as Arr from 'effect/Array'

import { accentForToken, memberInitial, resolveEventMembers } from '../view-helpers.js'

export const renderMemberAvatars = <Msg>(input: {
  readonly h: Html.Tags<Msg>
  readonly event: CalendarEvent
  readonly members: ReadonlyArray<CalendarMember>
  readonly highContrast?: boolean
}) => {
  const { h, highContrast = false } = input
  const members = resolveEventMembers(input)
  return (
    !Arr.isReadonlyArrayEmpty(members) &&
    h.span.class('inline-flex min-w-0 max-w-full flex-wrap items-center gap-0.5').children(
      Arr.map(members, (member) => {
        const { dot } = accentForToken(member.colorToken)
        return h.span
          .key(member.id)
          .attr('role', 'img')
          .attr('title', member.displayName)
          .attr('aria-label', member.displayName)
          .class(
            'inline-flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold leading-none'
          )
          .style({
            // Darken the pigment so white initials stay legible in both themes.
            backgroundColor: highContrast ? '#fff' : `color-mix(in srgb, ${dot} 65%, black)`,
            borderColor: highContrast ? '#000' : 'transparent',
            color: highContrast ? '#000' : '#fff',
          })
          .children(memberInitial(member.displayName))
      })
    )
  )
}
