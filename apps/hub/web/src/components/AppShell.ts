import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import * as Option from 'effect/Option'

import { AppRoute } from '../routes.js'
import { defaultHubSettings } from '../rpc.js'

const homeHref = AppRoute.print(AppRoute.Home())
const calendarHref = AppRoute.print(AppRoute.Calendar())
const remindersHref = AppRoute.print(AppRoute.Reminders())
const boardHref = AppRoute.print(AppRoute.Board())
const settingsHref = AppRoute.print(AppRoute.Settings())

const navLinkClass = (isActive: boolean): string =>
  isActive
    ? 'touch-target inline-flex items-center justify-center rounded-lg bg-[#18181B] px-4 py-2 text-sm font-medium text-[#FAF8F5]'
    : 'touch-target inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium text-[#52525B] hover:bg-[#F3EFE8] hover:text-[#18181B]'

const mobileTabClass = (isActive: boolean): string =>
  isActive
    ? 'touch-target flex flex-1 flex-col items-center justify-center rounded-lg bg-[#18181B] px-1 py-2 text-xs font-semibold text-[#FAF8F5]'
    : 'touch-target flex flex-1 flex-col items-center justify-center rounded-lg px-1 py-2 text-xs font-medium text-[#52525B] hover:bg-[#F3EFE8]'

export interface AppShellInput<Msg, R> {
  readonly h: Html.Tags<Msg>
  readonly active: 'home' | 'calendar' | 'reminders' | 'settings'
  readonly hubTitle: Option.Option<string>
  readonly subtitle: string
  readonly content: View.Input<Msg, R>
}

export const renderAppShell = <Msg, R>(input: AppShellInput<Msg, R>) => {
  const { active, content, h, subtitle } = input
  const hubTitle = Option.getOrElse(input.hubTitle, () => defaultHubSettings.hubTitle)
  return h.div.class('min-h-screen bg-[#FAF8F5] text-[#18181B]').children(
    h.header.class('sticky top-0 z-20 border-b border-[#E7E2D8] bg-[#FAF8F5]/95 backdrop-blur-xs').children(
      h.div.class('mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8').children(
        h.div.class('flex items-center gap-3').children(
          h.a
            .attr('href', homeHref)
            .class('touch-target flex items-center gap-3 rounded-lg pr-2')
            .children(
              h.span
                .class(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] font-mono-tabular text-sm font-bold text-[#18181B]'
                )
                .attr('aria-hidden', 'true')
                .children('H'),
              h.span
                .class('flex min-w-0 flex-col')
                .children(
                  h.span.class('break-words text-base font-semibold tracking-tight text-[#18181B]').children(hubTitle),
                  h.span.class('text-xs text-[#71717A]').children(subtitle)
                )
            )
        ),
        h.nav
          .attr('aria-label', 'Primary')
          .class('hidden items-center gap-2 md:flex')
          .children(
            h.a
              .attr('href', homeHref)
              .attr('aria-current', active === 'home' ? 'page' : undefined)
              .class(navLinkClass(active === 'home'))
              .children('Home'),
            h.a
              .attr('href', calendarHref)
              .attr('aria-current', active === 'calendar' ? 'page' : undefined)
              .class(navLinkClass(active === 'calendar'))
              .children('Calendar'),
            h.a
              .attr('href', remindersHref)
              .attr('aria-current', active === 'reminders' ? 'page' : undefined)
              .class(navLinkClass(active === 'reminders'))
              .children('Reminders'),
            h.a
              .attr('href', settingsHref)
              .attr('aria-current', active === 'settings' ? 'page' : undefined)
              .class(navLinkClass(active === 'settings'))
              .children('Settings'),
            h.a
              .attr('href', boardHref)
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-4 py-2 text-sm font-medium text-[#18181B] hover:border-[#D3CAB9] hover:bg-[#F3EFE8]'
              )
              .children('Wall Board')
          )
      )
    ),
    h.main.class('mx-auto max-w-7xl px-4 py-6 pb-24 sm:px-6 md:pb-10 lg:px-8').children(content),
    h.nav
      .attr('aria-label', 'Mobile navigation')
      .class(
        'fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 border-t border-[#E7E2D8] bg-[#FAF8F5]/95 px-3 py-2 backdrop-blur-xs md:hidden'
      )
      .children(
        h.a
          .attr('href', homeHref)
          .class(mobileTabClass(active === 'home'))
          .children('Home'),
        h.a
          .attr('href', calendarHref)
          .class(mobileTabClass(active === 'calendar'))
          .children('Calendar'),
        h.a
          .attr('href', remindersHref)
          .attr('aria-current', active === 'reminders' ? 'page' : undefined)
          .class(mobileTabClass(active === 'reminders'))
          .children('Reminders'),
        h.a.attr('href', boardHref).class(mobileTabClass(false)).children('Board'),
        h.a
          .attr('href', settingsHref)
          .attr('aria-current', active === 'settings' ? 'page' : undefined)
          .class(mobileTabClass(active === 'settings'))
          .children('Settings')
      )
  )
}
