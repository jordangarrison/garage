import { Router } from '@effect/ui'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { localSourceId } from '@garage/calendar'
import type { CalendarMember, CalendarSourceSummary } from '@garage/calendar'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'

import { App } from '../src/App.js'
import { AppRoute } from '../src/routes.js'
import { defaultHubSettings } from '../src/rpc.js'
import { AppServicesLayer } from '../src/services.js'
import { buildMemberWrite, calendarSourceStatus, memberDraft } from '../src/settings-helpers.js'
import { hubTestApi } from './rpc-fixture.js'

it('builds trimmed member writes and keeps the existing palette accent when editing', () => {
  assert.deepStrictEqual(buildMemberWrite({ ...memberDraft(), displayName: '   ' }), Option.none())
  const draft = memberDraft({ id: 'example', displayName: 'Member 1', colorToken: 'sage' })
  assert.deepStrictEqual(draft, { id: 'example', displayName: 'Member 1', colorToken: 'green' })
  assert.deepStrictEqual(
    buildMemberWrite({ ...draft, displayName: ' Member 2  ' }),
    Option.some({ id: 'example', displayName: 'Member 2', colorToken: 'green' })
  )
})

it('distinguishes local, paused, and synced calendar sources', () => {
  const source = {
    id: 'sample',
    name: 'Example source',
    isActive: true,
    lastSyncAt: null,
    ownerMemberId: null,
    colorToken: 'blue',
  }
  assert.strictEqual(calendarSourceStatus({ ...source, provider: 'local' }), 'On this Hub')
  assert.strictEqual(calendarSourceStatus({ ...source, provider: 'google', isActive: false }), 'Paused')
  assert.strictEqual(calendarSourceStatus({ ...source, provider: 'google' }), 'Not synced yet')
  assert.strictEqual(calendarSourceStatus({ ...source, provider: 'google', lastSyncAt: 100 }), 'Synced')
})

it.effect('edits members and display settings from /settings and syncs calendar sources', () =>
  Effect.gen(function* () {
    const api = hubTestApi(
      Effect.sync(() => {
        let member = Option.none<CalendarMember>()
        let settings = defaultHubSettings
        let lastSyncAt = Option.none<number>()
        let local: CalendarSourceSummary = {
          id: localSourceId,
          name: 'Local',
          provider: 'local',
          isActive: true,
          lastSyncAt: null,
          ownerMemberId: null,
          colorToken: 'blue',
        }
        let source = Option.some<CalendarSourceSummary>({
          ...local,
          id: 'sample-source',
          name: 'Example source',
          provider: 'google',
          colorToken: 'ochre',
        })
        return {
          'hub.bootstrap': () =>
            Effect.sync(() => ({
              members: Option.toArray(member),
              settings,
              demoMode: false,
              googleOAuthConfigured: true,
              feeds: [],
            })),
          'hub.saveMember': (write) =>
            Effect.sync(() => {
              assert.strictEqual(write.id, Option.getOrUndefined(Option.map(member, (saved) => saved.id)))
              assert.strictEqual(write.colorToken, 'plum')
              const saved = { ...write, id: 'sample-member' }
              member = Option.some(saved)
              return saved
            }),
          'hub.deleteMember': ({ id }) =>
            Effect.sync(() => {
              assert.strictEqual(id, Option.getOrUndefined(Option.map(member, (saved) => saved.id)))
              member = Option.none()
            }),
          'hub.updateSettings': (write) =>
            Effect.sync(() => {
              if (write.themePreset === 'custom') {
                assert.deepStrictEqual(write, {
                  ...settings,
                  themePreset: 'custom',
                  customBgHex: '#102030',
                  customAccentHex: '#F3ACCE',
                })
              } else {
                assert.deepStrictEqual(write, {
                  ...defaultHubSettings,
                  hubTitle: 'Example Hub',
                  clockFormat: '24h',
                  defaultEink: true,
                  timezone: settings.hubTitle === 'Hub' ? 'local' : 'America/Chicago',
                })
              }
              settings = write
              return settings
            }),
          'calendar.listSources': () =>
            Effect.sync(() => [
              local,
              ...Option.toArray(
                Option.map(source, (saved) => ({ ...saved, lastSyncAt: Option.getOrNull(lastSyncAt) }))
              ),
            ]),
          'calendar.updateSource': (write) =>
            Effect.sync(() => {
              if (write.id === local.id) {
                local = { ...local, colorToken: write.colorToken ?? local.colorToken }
                return
              }
              source = Option.map(source, (saved) => ({ ...saved, ...write }))
            }),
          'calendar.disconnectSource': ({ id }) =>
            Effect.sync(() => {
              assert.equal(id, 'sample-source')
              source = Option.none()
            }),
          'calendar.triggerSync': () =>
            Effect.sync(() => {
              lastSyncAt = Option.some(100)
              return { syncedSources: 1, skippedSources: 0 }
            }),
        }
      })
    )
    const services = AppServicesLayer.pipe(Layer.provideMerge(api))
    const context = yield* Layer.build(
      Layer.mergeAll(Router.memory({ routes: AppRoute, url: '/settings?google=connected' }), TestHost.layer(), services)
    )
    const props = Router.currentRoute(AppRoute).pipe(
      Effect.map((route) => ({
        route,
        initialNowMs: 1_796_472_000_000,
        offsetMinutes: 0,
      }))
    )
    const play = yield* HtmlPlay.make(App, props).pipe(Effect.provide(context))
    const connect = HtmlLocator.role('link', { name: 'Connect Google Calendar' })
    yield* play.expect(connect).toHaveAttribute('href', '/api/auth/google/start')
    yield* play.expect(connect).toHaveAttribute('target', '_top')
    yield* play.expect(Locator.text('Google Calendar connected.', { exact: true })).toHaveCount(1)
    const name = HtmlLocator.label('Name', { exact: true })
    yield* play.submit(name)
    yield* play.expect(HtmlLocator.role('alert')).toHaveText('Enter a name.')
    yield* play.type(name, '  Member 1  ')
    yield* play.click('Plum')
    yield* play.submit(name)
    const assignment = HtmlLocator.role('combobox', { name: 'Family member for Example source' })
    yield* play.change(assignment, 'sample-member')
    yield* play.expect(assignment).toHaveValue('sample-member')
    const localPlum = HtmlLocator.role('button', { name: 'Set Local event color to Plum' })
    const googleGreen = HtmlLocator.role('button', { name: 'Set Example source event color to Sage green' })
    yield* play.click(localPlum)
    yield* play.click(googleGreen)
    yield* play.expect(localPlum).toHaveAttribute('aria-pressed', 'true')
    yield* play.expect(googleGreen).toHaveAttribute('aria-pressed', 'true')
    yield* play.expect(assignment).toHaveValue('sample-member')
    yield* play.click(HtmlLocator.role('button', { name: 'Edit Member 1' }))
    yield* play.expect(name).toHaveValue('Member 1')
    yield* play.type(name, 'Member 2')
    yield* play.submit(name)
    yield* play.click(HtmlLocator.role('button', { name: 'Delete Member 2' }))
    yield* play.click('Confirm Delete')
    yield* play.expect(Locator.text('Member 2', { exact: true })).toBeAbsent()

    const title = HtmlLocator.label('Hub display title')
    yield* play.type(title, '')
    yield* play.submit(title)
    yield* play.expect(HtmlLocator.role('alert')).toHaveText('Enter a Hub display title.')
    yield* play.type(title, ' Example Hub ')
    yield* play.change(HtmlLocator.role('combobox', { name: 'Clock format' }), '24h')
    yield* play.change(HtmlLocator.role('checkbox', { name: 'Default Wall Board E-Ink mode' }), { checked: true })
    yield* play.submit(title)
    yield* play.expect(Locator.text('Example Hub', { exact: true })).toHaveCount(1)
    yield* play.expect(title).toHaveValue('Example Hub')

    yield* play.change(HtmlLocator.role('combobox', { name: 'Timezone' }), 'America/Chicago')
    yield* play.click(HtmlLocator.role('button', { name: 'Save Timezone' }))
    yield* play.expect(Locator.text('Timezone saved.', { exact: true })).toHaveCount(1)

    const theme = HtmlLocator.role('combobox', { name: 'Shared Color Theme' })
    yield* play.change(theme, 'custom')
    yield* play.change(HtmlLocator.label('Custom Background'), '#102030')
    yield* play.change(HtmlLocator.label('Custom Accent'), '#F3ACCE')
    yield* play.click(HtmlLocator.role('button', { name: 'Save Shared Theme' }))
    yield* play.expect(Locator.text('Shared theme saved.', { exact: true })).toHaveCount(1)
    yield* play.expect(theme).toHaveValue('custom')

    yield* play.expect(Locator.text('Not synced yet', { exact: true })).toHaveCount(1)
    yield* play.click('Sync Now')
    yield* play.expect(Locator.text('Synced', { exact: true })).toHaveCount(1)
    yield* play.expect(Locator.text('Synced 1 source', { exact: true })).toHaveCount(1)
    yield* play.change(HtmlLocator.role('checkbox', { name: 'Sync Example source' }), { checked: false })
    yield* play.expect(Locator.text('Paused', { exact: true })).toHaveCount(1)
    yield* play.expect(googleGreen).toHaveAttribute('aria-pressed', 'true')
    const displayName = HtmlLocator.role('textbox', { name: 'Display name for Example source' })
    yield* play.type(displayName, '')
    yield* play.submit(displayName)
    yield* play.expect(HtmlLocator.role('alert')).toHaveText('Enter a display name.')
    yield* play.type(displayName, ' Family ')
    yield* play.submit(displayName)
    yield* play.expect(Locator.text('Calendar source updated.', { exact: true })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('textbox', { name: 'Display name for Family' })).toHaveValue('Family')
    yield* play.click(HtmlLocator.role('button', { name: 'Disconnect Family' }))
    yield* play.click('Confirm Disconnect')
    yield* play.expect(Locator.text('Calendar disconnected.', { exact: true })).toHaveCount(1)
    yield* play.expect(Locator.text('Family', { exact: true })).toBeAbsent()
  })
)
