import { HtmlCommand } from '@effect/ui/html'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { AppSwitcher, garageApps } from '../src/index.js'
import type { GarageApp, GarageAppId } from '../src/index.js'

const trigger = HtmlLocator.role('button', { name: 'Switch Garage app' })
const panel = Locator.tag('nav')

it('lists the canonical Garage entry points', () => {
  const expected = { hub: '/', planner: '/planner/' } satisfies Readonly<Record<GarageAppId, GarageApp['href']>>
  assert.deepStrictEqual(garageApps, [
    { id: 'hub', label: 'Hub', href: expected.hub },
    { id: 'planner', label: 'Planner', href: expected.planner },
  ])
})

it.effect('opens the labeled disclosure with native links and marks the active app', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(AppSwitcher, { active: 'planner', panelId: 'garage-panel' })
    scene.expect(trigger).toHaveAttribute('type', 'button')
    scene.expect(trigger).toHaveAttribute('aria-controls', 'garage-panel')
    scene.expect(trigger).toHaveAttribute('aria-expanded', 'false')
    scene.click(trigger).expect(trigger).toHaveAttribute('aria-expanded', 'true')
    scene.expect(panel).toHaveAttribute('id', 'garage-panel')
    scene.expect(panel).toHaveAttribute('aria-label', 'Garage apps')
    const hub = HtmlLocator.role('link', { name: 'Hub' })
    const planner = HtmlLocator.role('link', { name: 'Planner' })
    scene.expect(hub).toHaveAttribute('href', '/')
    scene.expect(hub).toHaveAttribute('target', '_top')
    scene.expect(hub).toHaveAttribute('aria-current', false)
    scene.expect(planner).toHaveAttribute('href', '/planner/')
    scene.expect(planner).toHaveAttribute('target', '_top')
    scene.expect(planner).toHaveAttribute('aria-current', 'true')
    scene.click(trigger).expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
)

it.effect('closes on Escape and requests focus on the toggle', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(AppSwitcher, { active: 'hub', panelId: 'garage-panel' })
    scene.click(trigger)
    scene.fireDocument('keydown', { key: 'Escape' }).expectDefaultPrevented()
    scene.resolve(HtmlCommand.Focus, { found: true })
    scene.expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
)

it.effect('follows the browser when click-outside dismisses the auto popover', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(AppSwitcher, { active: 'hub', panelId: 'garage-panel' })
    scene.expect(panel).toHaveAttribute('popover', 'auto')
    scene.click(trigger)
    // The browser owns light dismiss; the test host delivers its toggle event.
    scene.fire(panel, 'toggle', { open: false, oldState: 'open', newState: 'closed' })
    scene.expect(trigger).toHaveAttribute('aria-expanded', 'false')
    scene.click(trigger).expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
)

it.effect('opens shared settings through native navigation and marks it as current', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(AppSwitcher, { active: 'settings', panelId: 'garage-panel' })
    scene.click(trigger)
    const settings = HtmlLocator.role('link', { name: 'Settings' })
    scene.expect(settings).toHaveAttribute('href', '/settings')
    scene.expect(settings).toHaveAttribute('target', '_top')
    scene.expect(settings).toHaveAttribute('aria-current', 'true')
    scene.expect(HtmlLocator.role('link', { name: 'Hub' })).toHaveAttribute('aria-current', false)
    scene.expect(Locator.tag('hr')).toHaveAttribute('class', 'garage-switcher__divider')
  })
)
