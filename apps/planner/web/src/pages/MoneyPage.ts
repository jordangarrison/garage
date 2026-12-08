import type { Html } from '@effect/ui/html'
import { formatDollars, spendSeries } from '@garage/planner'
import type { MoneySnapshot, PlannerProject } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import { projectPath } from '../routes.js'

const chart = <Msg>(h: Html.H<Msg>, money: MoneySnapshot) => {
  const series = spendSeries(money)
  // Include the margin in the domain so the guide stays visible in either scenario.
  const peak = Arr.reduce(series, 0, (max, bar) => Math.max(max, bar.amount))
  const limit = Math.max(peak, money.avgMonthlyFlow, 1) * 1.12
  const baseline = 152
  const height = (value: number) => (value / limit) * 138
  const marginY = baseline - height(money.avgMonthlyFlow)
  const slot = 560 / Math.max(series.length, 1)
  const width = Math.min(30, slot * 0.65)
  return h
    .el('svg')
    .attr('class', 'mny-chart')
    .attr('viewBox', '0 0 560 184')
    .attr('role', 'img')
    .attr(
      'aria-label',
      `Spend over time, ${money.leverageSpread ? 'spread over time' : 'pay cash'}. ${Arr.join(
        Arr.map(series, (bar) => `${bar.label}: ${formatDollars(bar.amount)}`),
        ', '
      )}`
    )
    .children(
      h
        .el('line')
        .attr('x1', '0')
        .attr('x2', '560')
        .attr('y1', String(marginY))
        .attr('y2', String(marginY))
        .attr('stroke', '#c7a86a')
        .attr('stroke-width', '1.5')
        .attr('stroke-dasharray', '5 4'),
      ...Arr.map(series, (bar, index) => {
        const center = (index + 0.5) * slot
        const size = height(bar.amount)
        return h.el('g').children(
          h
            .el('rect')
            .attr('x', String(center - width / 2))
            .attr('y', String(baseline - size))
            .attr('width', String(width))
            .attr('height', String(size))
            .attr('rx', '4')
            .attr('fill', !money.leverageSpread && bar.amount === peak ? '#b87a5a' : '#8a9b67'),
          h
            .el('text')
            .attr('x', String(center))
            .attr('y', '172')
            .attr('text-anchor', 'middle')
            .attr('font-size', '10')
            .attr('font-family', 'var(--mono)')
            .attr('fill', 'var(--muted2)')
            .children(bar.label)
        )
      }),
      h
        .el('text')
        .attr('x', '2')
        .attr('y', String(marginY - 5))
        .attr('font-size', '10')
        .attr('font-family', 'var(--mono)')
        .attr('fill', 'var(--warn-fg)')
        .children(`+${formatDollars(money.avgMonthlyFlow)} monthly margin`)
    )
}

export const MoneyPage =
  <Msg>(h: Html.H<Msg>) =>
  (
    money: MoneySnapshot,
    projects: ReadonlyArray<PlannerProject>,
    choose: (spread: boolean) => Msg,
    saving: boolean
  ) => {
    const maxAllocation = Arr.reduce(money.allocations, 1, (max, entry) => Math.max(max, entry.amount))
    const stat = (label: string, value: string, tone: 'dark' | 'positive' | 'normal') =>
      h.div
        .class(tone === 'dark' ? 'mny-stat mny-stat-dark' : 'card mny-stat')
        .children(
          h.div.class('mny-stat-label', tone === 'dark' && 'mny-stat-label-dark').children(label),
          h.div.class('mny-stat-val', tone === 'positive' && 'mny-stat-pos').children(value)
        )
    const toggle = (spread: boolean, label: string) =>
      h.button
        .attr('type', 'button')
        .class('mny-toggle', money.leverageSpread === spread && 'mny-toggle-active')
        .attr('aria-pressed', String(money.leverageSpread === spread))
        .disabled(saving || money.leverageSpread === spread)
        .on('click', choose(spread))
        .children(label)
    return h.div.class('pad screen').children(
      h.h1.class('screen-title').children('Money'),
      h.p
        .class('screen-sub')
        .children(
          'Leverage and allocation — not affordability. We can pay cash; the question is the smartest way to deploy it over time.'
        ),
      h.div
        .class('mny-stats')
        .children(
          stat('CASH ON HAND', formatDollars(money.cashOnHand), 'dark'),
          stat('AVG MONTHLY FLOW', `+${formatDollars(money.avgMonthlyFlow)}`, 'positive'),
          stat('COMMITTED / RUNNING', formatDollars(money.committedSpend), 'normal')
        ),
      h.section
        .class('card mny-spend')
        .children(
          h.div
            .class('mny-spend-head')
            .children(
              h.h2.class('mny-spend-title').children('Spend over time'),
              h.div.class('mny-toggles').children(toggle(false, 'Pay cash'), toggle(true, 'Spread over time'))
            ),
          h.p
            .class('mny-caption')
            .children(
              money.leverageSpread
                ? 'Spread the cost over several months and keep more cash on hand.'
                : 'Paying cash puts the full purchase in one month. Compare that month with the monthly margin.'
            ),
          chart(h, money)
        ),
      h.div.class('mny-bottom').children(
        h.section.class('card mny-alloc').children(
          h.h2.class('mny-alloc-title').children('Allocation by project'),
          h.div.class('mny-alloc-list').children(
            ...Arr.map(money.allocations, (entry) => {
              const project = Arr.findFirst(
                projects,
                (candidate) => entry.name === candidate.name || entry.name === `${candidate.name} (planned)`
              ).pipe(Option.getOrUndefined)
              const name = [h.span.class('mny-alloc-dot').style({ background: entry.color }), entry.name]
              return h.div.children(
                h.div.class('mny-alloc-head').children(
                  project === undefined
                    ? h.span.class('mny-alloc-name').children(...name)
                    : h.a
                        .class('mny-alloc-name')
                        .attr('href', projectPath({ id: project.id }))
                        .children(...name),
                  h.span.class('mny-alloc-amt').children(formatDollars(entry.amount))
                ),
                h.div
                  .class('mny-track')
                  .children(
                    h.div
                      .class('mny-track-fill')
                      .style({ width: `${Math.floor((entry.amount * 100) / maxAllocation)}%`, background: entry.color })
                  )
              )
            })
          )
        ),
        h.aside
          .class('mny-note')
          .children(
            h.h2.class('mny-note-title').children('The leverage view'),
            h.p
              .class('mny-note-body')
              .children(
                'We can pay cash. The question is the smartest way to deploy it. Compare spending with the ',
                h.strong.class('mny-note-strong').children(formatDollars(money.avgMonthlyFlow)),
                ' monthly margin to see how much cash stays available for other projects.'
              )
          )
      )
    )
  }
