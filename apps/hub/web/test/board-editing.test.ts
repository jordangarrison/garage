import { Router } from '@effect/ui'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { DayNote } from '@garage/calendar'
import { Checklist } from '@garage/checklists'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Ref from 'effect/Ref'
import { afterEach, vi } from 'vitest'

import { App } from '../src/App.js'
import { AppRoute } from '../src/routes.js'
import { defaultHubSettings } from '../src/rpc.js'
import type { HubSettings } from '../src/rpc.js'
import { AppServicesLayer } from '../src/services.js'
import { hubTestApi } from './rpc-fixture.js'

const today = '2026-12-05'
const tomorrow = '2026-12-06'
const initialNowMs = Date.UTC(2026, 11, 5, 12)
const sunday = 'Sunday, December 6, 2026'
const button = (name: string) => HtmlLocator.role('button', { name })
const dialog = (name: string) => HtmlLocator.role('dialog', { name })
const exact = (value: string) => Locator.text(value, { exact: true })

const playBoard = Effect.fn('test.playBoard')(function* (api: ReturnType<typeof hubTestApi>) {
  const runtime = yield* Layer.build(
    Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: '/board' }),
      TestHost.layer(),
      AppServicesLayer.pipe(Layer.provideMerge(api))
    )
  )
  return yield* HtmlPlay.make(App, { route: AppRoute.Board(), initialNowMs, offsetMinutes: 0 }).pipe(
    Effect.provide(runtime)
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it.effect('edits the Pinned Note and refreshes the idle board preview after saving', () =>
  Effect.gen(function* () {
    const note = yield* Ref.make(DayNote.make({ dateIso: today, text: 'Original note', strokes: [], updatedAtMs: 10 }))
    const api = hubTestApi(
      Effect.succeed({
        'calendar.getDayNote': ({ dateIso }) => {
          assert.strictEqual(dateIso, today)
          return Ref.get(note)
        },
        'calendar.upsertDayNote': ({ dateIso, note: write }) =>
          Effect.gen(function* () {
            assert.strictEqual(dateIso, today)
            const saved = { ...write, dateIso, updatedAtMs: 11 }
            yield* Ref.set(note, saved)
            return saved
          }),
      })
    )
    const play = yield* playBoard(api)
    yield* play.expect(exact('Original note')).toHaveCount(1)
    yield* play.expect(button('Save Note')).toBeAbsent()
    yield* play.click(button('Expand Pinned Note'))
    yield* play.expect(dialog('Pinned Note')).toHaveCount(1)
    yield* play.expect(Locator.attr('aria-label', `Ink scratchpad for ${today}`)).toHaveCount(1)
    yield* play.click(button('Pen color: Blue'))
    yield* play.expect(button('Pen color: Blue')).toHaveAttribute('aria-pressed', 'true')
    yield* play.click(button('Pen + Touch'))
    yield* play.expect(button('Stylus only')).toHaveAttribute('aria-pressed', 'true')
    yield* play.type(HtmlLocator.label('Typed note'), 'Wall note')
    yield* play.click(button('Save Note'))
    yield* play.expect(exact('Saved to hub')).toHaveCount(1)
    yield* play.fire(dialog('Pinned Note'), 'cancel')
    yield* play.expect(button('Save Note')).toBeAbsent()
    yield* play.expect(exact('Wall note')).toHaveCount(1)
  })
)

it.effect('opens day-specific event forms and scratchpads from Today and the upcoming agenda', () =>
  Effect.gen(function* () {
    const source = {
      id: 'shared-google',
      name: 'Shared calendar',
      provider: 'google' as const,
      isActive: true,
      lastSyncAt: null,
      ownerMemberId: null,
      colorToken: 'blue' as const,
    }
    const dayEvent = (day: number, title: string) => ({
      id: `event-${String(day)}`,
      sourceId: source.id,
      externalId: `remote-${String(day)}`,
      recurringEventId: 'series',
      title,
      description: '',
      location: '',
      startAtMs: Date.UTC(2026, 11, day, 12),
      endAtMs: Date.UTC(2026, 11, day, 13),
      allDay: false,
      memberIds: ['alex'],
    })
    const api = hubTestApi(
      Effect.succeed({
        'calendar.listSources': () => Effect.succeed([source]),
        'calendar.listEvents': () => Effect.succeed([dayEvent(5, 'Swim lesson'), dayEvent(6, 'Family dinner')]),
        'hub.bootstrap': () =>
          Effect.succeed({
            members: [{ id: 'alex', displayName: 'Alex', colorToken: 'blue' }],
            settings: { ...defaultHubSettings, timezone: 'UTC' },
            demoMode: false,
            googleOAuthConfigured: false,
            feeds: [],
          }),
      })
    )
    const play = yield* playBoard(api)
    yield* Effect.forEach(
      [
        { dateIso: today, agenda: 'Today', event: 'Swim lesson' },
        { dateIso: tomorrow, agenda: sunday, event: 'Family dinner' },
      ],
      ({ dateIso, agenda, event }) =>
        Effect.gen(function* () {
          yield* play.click(button(`Expand ${agenda}`))
          yield* play.click(button('+ Add Event'))
          yield* play.expect(dialog('New event')).toHaveCount(1)
          yield* play.expect(HtmlLocator.label('Start date')).toHaveValue(dateIso)
          yield* play.expect(HtmlLocator.role('option', { name: 'Google · Shared calendar' })).toHaveCount(1)
          yield* play.fire(dialog('New event'), 'cancel')
          yield* play.expect(dialog('New event')).toBeAbsent()
          yield* play.expect(dialog(agenda)).toHaveCount(1)

          yield* play.click(button(`Edit ${event}`))
          yield* play.expect(dialog('Edit event')).toHaveCount(1)
          yield* play.expect(HtmlLocator.label('Title')).toHaveValue(event)
          yield* play.expect(button('Alex')).toHaveAttribute('aria-pressed', 'true')
          yield* play.expect(HtmlLocator.label('Apply members to all occurrences in this series')).toHaveCount(1)
          yield* play.expect(exact('Google · Shared calendar (two-way sync)')).toHaveCount(1)
          yield* play.expect(button('Delete')).toHaveCount(1)
          yield* play.click(button('Cancel'))
          yield* play.expect(dialog('Edit event')).toBeAbsent()

          yield* play.click(button('✎ Draw / Note'))
          yield* play.expect(Locator.attr('aria-label', `Ink scratchpad for ${dateIso}`)).toHaveCount(1)
          yield* play.click(button('Back'))
          yield* play.expect(dialog(agenda)).toHaveCount(1)
          yield* play.expect(button(`Edit ${event}`)).toHaveCount(1)
          yield* play.click(button('Close'))
        }),
      { concurrency: 1, discard: true }
    )
  })
)

it.effect('creates a checklist from the empty reminders overlay and edits it in place', () =>
  Effect.gen(function* () {
    const checklists = yield* Ref.make<ReadonlyArray<Checklist>>([])
    const api = hubTestApi(
      Effect.succeed({
        'checklists.list': () => Ref.get(checklists),
        'checklists.create': ({ items, ...fields }) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(items, ['Wipe the desk'])
            assert.strictEqual(fields.pinnedToBoard, true)
            const checklist = Checklist.make({
              ...fields,
              id: 'desk',
              items: [{ id: 'wipe', label: 'Wipe the desk', sortOrder: 0 }],
              createdAtMs: 10,
              updatedAtMs: 10,
            })
            yield* Ref.set(checklists, [checklist])
            return checklist
          }),
        'checklists.getWeek': ({ id, weekStartIso }) => Effect.succeed({ checklistId: id, weekStartIso, checks: [] }),
      })
    )
    const play = yield* playBoard(api)
    yield* play.click(button('Daily Reminders'))
    yield* play.expect(dialog('Daily Reminders')).toHaveCount(1)
    yield* play.click(button('+ New Checklist'))
    yield* play.expect(dialog('New Checklist')).toHaveCount(1)
    yield* play.type(HtmlLocator.label('Title'), 'Desk reset')
    yield* play.type(HtmlLocator.role('textbox', { name: /^Reminders/u }), 'Wipe the desk')
    yield* play.click(button('Save checklist'))
    yield* play.expect(dialog('New Checklist')).toBeAbsent()
    yield* play.click(button('Edit Desk reset'))
    yield* play.expect(dialog('Edit Checklist')).toHaveCount(1)
    yield* play.expect(HtmlLocator.label('Title')).toHaveValue('Desk reset')
    yield* play.click(button('Cancel'))
    yield* play.expect(dialog('Edit Checklist')).toBeAbsent()
    yield* play.expect(button('Edit Desk reset')).toHaveCount(1)
  })
)

it.effect('saves a shared color from the board and shows it selected on reopen', () =>
  Effect.gen(function* () {
    const root = { dataset: { palette: '', theme: '' }, style: { colorScheme: '' } }
    vi.stubGlobal('document', { documentElement: root, querySelector: () => null })
    const original: HubSettings = { ...defaultHubSettings, hubTitle: 'Sample Hub', clockFormat: '24h' }
    const settings = yield* Ref.make(original)
    const api = hubTestApi(
      Effect.succeed({
        'hub.bootstrap': () =>
          Effect.map(Ref.get(settings), (settings) => ({
            settings,
            members: [],
            demoMode: false,
            googleOAuthConfigured: false,
            feeds: [],
          })),
        'hub.updateSettings': (write) => Ref.set(settings, write).pipe(Effect.as(write)),
      })
    )
    const play = yield* playBoard(api)
    yield* play.click(button('Colors'))
    yield* play.expect(dialog('Board Colors')).toHaveCount(1)
    yield* play.expect(button('System')).toHaveAttribute('aria-pressed', 'true')
    yield* play.expect(button('Blush Pink')).toHaveCount(1)
    yield* play.click(button('Charcoal'))
    yield* play.expect(dialog('Board Colors')).toBeAbsent()
    const saved = yield* Ref.get(settings)
    assert.deepStrictEqual(saved, { ...original, themePreset: 'charcoal' })
    assert.strictEqual(root.dataset.palette, 'charcoal')
    assert.strictEqual(root.dataset.theme, 'dark')
    yield* play.click(button('Colors'))
    yield* play.expect(button('Charcoal')).toHaveAttribute('aria-pressed', 'true')
  })
)
