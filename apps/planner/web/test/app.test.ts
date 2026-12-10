import { Router } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { demoPlannerSnapshot, PlannerDocBlock } from '@garage/planner'
import type { PlannerDoc, PlannerPiece, PlannerPocket, PlannerSnapshot } from '@garage/planner'
import { defaultSuiteThemeSettings } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Ref from 'effect/Ref'
import * as Schedule from 'effect/Schedule'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import type { PlannerApi } from '../src/api.js'
import { App } from '../src/App.js'
import { AppRoute } from '../src/routes.js'
import { PlannerChange } from '../src/rpc.js'
import { AppServicesLayer } from '../src/services.js'
import { plannerTestApi } from './rpc-fixture.js'

const nowMs = Date.UTC(2026, 5, 13, 12)
const defaultApi = plannerTestApi(Effect.succeed({}))
const exact = (name: string) => Locator.text(name, { exact: true })
const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const dialog = (name: string) => HtmlLocator.role('dialog', { name })
const themeButton = (name: string) => Locator.inside(Locator.tag('aside'), button(name))

const calendarSnapshot: PlannerSnapshot = {
  ...demoPlannerSnapshot,
  pockets: [
    {
      id: 'calendar-matched',
      source: 'calendar',
      whenLabel: 'Tomorrow · Afternoon',
      duration: 'Full day',
      fit: 'Bed 1 — front-left',
      note: 'Front garden · fits Day',
      matchedProjectId: 'garden',
      matchedPieceId: 'g2',
    },
    ...Arr.map(['Monday', 'Tuesday', 'Wednesday'], (day): PlannerPocket => ({
      id: day,
      source: 'calendar',
      whenLabel: `${day} · Evening`,
      duration: 'Half day',
      fit: 'Open pocket',
      note: 'Clear window',
    })),
  ],
  calendarEvents: [
    {
      id: 'timed',
      title: 'Library visit',
      startMs: Date.parse('2026-06-14T10:00:00'),
      endMs: Date.parse('2026-06-14T11:30:00'),
      allDay: false,
    },
    {
      id: 'all-day',
      title: 'Neighborhood fair',
      startMs: Date.UTC(2026, 5, 15),
      endMs: Date.UTC(2026, 5, 16),
      allDay: true,
    },
  ],
}
const snapshotApi = (snapshot: PlannerSnapshot) =>
  plannerTestApi(Effect.succeed({ 'planner.getSnapshot': () => Effect.succeed(snapshot) }))

const mountApp = Effect.gen(function* () {
  const route = yield* Router.currentRoute(AppRoute)
  return yield* HtmlPlay.make(App, { route, nowMs })
})

const playAt = Effect.fn('plannerTest.playAt')(function* (url: string, api: Layer.Layer<PlannerApi> = defaultApi) {
  const services = AppServicesLayer.pipe(Layer.provideMerge(api))
  const runtime = yield* Layer.build(
    Layer.mergeAll(services, Router.memory({ routes: AppRoute, url }), TestHost.layer())
  )
  return yield* mountApp.pipe(Effect.provide(runtime))
})

const screens = [
  { url: '/', text: 'The money picture', title: 'Home' },
  { url: '/projects', text: 'Repeatable deliverable', title: 'Projects' },
  { url: '/projects/garden', text: 'Spent to date', title: 'Projects' },
  { url: '/money', text: 'Spend over time', title: 'Money' },
  { url: '/time', text: 'Fit by effort', title: 'Time' },
  { url: '/documents?doc=d1', text: 'Three beds, repeating structure', title: 'Documents' },
]

it.effect('renders the household members supplied by Garage', () =>
  Effect.gen(function* () {
    const play = yield* playAt(
      '/',
      plannerTestApi(
        Effect.succeed({
          'planner.suiteSettings': () =>
            Effect.succeedSome({
              ...defaultSuiteThemeSettings,
              timezone: 'UTC',
              themePreset: 'sage',
              members: [{ id: 'sample-member', displayName: 'Sample Member', colorToken: 'green' }],
            }),
        })
      )
    )
    yield* play.expect(Locator.inside(Locator.tag('aside'), exact('Sample Member'))).toHaveCount(1)
    assert.strictEqual(play.root.model()?.palette.themePreset, 'sage')
  })
)

it.effect('reads all six routes and renders their snapshot-backed screens', () =>
  Effect.forEach(
    screens,
    ({ url, text, title }) =>
      Effect.gen(function* () {
        const route = yield* Router.currentRoute(AppRoute)
        const page = yield* HtmlServer.renderToHtml(App, { route, nowMs })
        assert.include(page.head, `${title} · Planner`)
        assert.include(page.html, text)
      }).pipe(
        Effect.provide([
          Router.static({ routes: AppRoute, url }),
          AppServicesLayer.pipe(Layer.provideMerge(defaultApi)),
        ])
      ),
    { concurrency: 1, discard: true }
  )
)

it.effect('mounts separate desktop and mobile switchers with native links to Hub', () =>
  Effect.gen(function* () {
    const page = yield* HtmlServer.renderToHtml(App, { route: AppRoute.Home(), nowMs })
    assert.include(page.html, 'aria-controls="planner-app-switcher"')
    assert.include(page.html, 'aria-controls="planner-mobile-app-switcher"')
    const hubLinks = Str.matchAll(/<a[^>]+href="\/"[^>]+target="_top"[^>]*>Hub<\/a>/gu)(page.html)
    assert.lengthOf([...hubLinks], 2)
  }).pipe(
    Effect.provide([
      Router.static({ routes: AppRoute, url: '/' }),
      AppServicesLayer.pipe(Layer.provideMerge(defaultApi)),
    ])
  )
)

it.effect('prints project detail links after the router sets the base', () =>
  Effect.gen(function* () {
    yield* Effect.acquireRelease(
      Effect.sync(() => AppRoute.setBase('/planner')),
      () => Effect.sync(() => AppRoute.setBase(''))
    )
    const url = '/planner/projects/garden'
    const page = yield* Effect.gen(function* () {
      const route = yield* Router.currentRoute(AppRoute)
      return yield* HtmlServer.renderToHtml(App, { route, nowMs })
    }).pipe(
      Effect.provide([Router.static({ routes: AppRoute, url }), AppServicesLayer.pipe(Layer.provideMerge(defaultApi))])
    )
    assert.match(page.html, /<a class="pd-back" href="\/planner\/projects"/u)
    assert.match(page.html, /<a class="pd-rail-k" href="\/planner\/money"/u)
    assert.match(page.html, /<a class="pd-rail-k" href="\/planner\/time"/u)
  })
)

it.effect('shows live calendar status and formats timed and all-day events on Time', () =>
  Effect.gen(function* () {
    const play = yield* playAt('/time', snapshotApi(calendarSnapshot))
    yield* play.expect(exact('Live from Calendar · 2 events this week')).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('heading', { name: 'On your calendar' })).toHaveCount(1)
    yield* play.expect(exact('Library visit')).toHaveCount(1)
    yield* play.expect(exact('Sun, Jun 14 · 10:00–11:30 AM')).toHaveCount(1)
    yield* play.expect(exact('Neighborhood fair')).toHaveCount(1)
    yield* play.expect(exact('Mon, Jun 15 · All day')).toHaveCount(1)
  })
)

it.effect('shows a singular live calendar count even when there are no pockets', () =>
  Effect.gen(function* () {
    const snapshot = { ...calendarSnapshot, pockets: [], calendarEvents: Arr.take(calendarSnapshot.calendarEvents, 1) }
    const play = yield* playAt('/time', snapshotApi(snapshot))
    yield* play.expect(exact('Live from Calendar · 1 event this week')).toHaveCount(1)
  })
)

it.effect('shows the calm calendar empty state even when there are live pockets', () =>
  Effect.gen(function* () {
    const play = yield* playAt('/time', snapshotApi({ ...calendarSnapshot, calendarEvents: [] }))
    yield* play.expect(exact('Live from Calendar · 0 events this week')).toHaveCount(1)
    yield* play.expect(exact('No upcoming calendar events this week — all windows open')).toHaveCount(1)
  })
)

it.effect.each(['/time', '/'])('opens the matched piece drawer when a pocket on %s is clicked', (url) =>
  Effect.gen(function* () {
    const play = yield* playAt(url, snapshotApi(calendarSnapshot))
    if (url === '/') {
      yield* play.expect(exact('Calendar')).toHaveCount(3)
      yield* play.expect(exact('Wednesday · Evening')).toBeAbsent()
    }
    yield* play.expect(button(/Monday · Evening/u)).toBeAbsent()
    yield* play.click(button(/Tomorrow · Afternoon/u))
    yield* play.expect(exact('Spent to date')).toHaveCount(1)
    yield* play.expect(dialog('Bed 1 — front-left')).toHaveCount(1)
  })
)

it.effect('cycles System → Light → Dark → System', () =>
  Effect.gen(function* () {
    const play = yield* playAt('/')
    yield* play.click(themeButton('Theme: System. Switch to Light'))
    yield* play.click(themeButton('Theme: Light. Switch to Dark'))
    yield* play.click(themeButton('Theme: Dark. Switch to System'))
    yield* play.expect(themeButton('Theme: System. Switch to Light')).toHaveCount(1)
  })
)

it.effect('checks a task in the piece drawer and refreshes live task counts', () =>
  Effect.gen(function* () {
    const saved = yield* Ref.make(demoPlannerSnapshot)
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () => Ref.get(saved),
        'planner.toggleTask': ({ taskId }) =>
          Effect.gen(function* () {
            assert.strictEqual(taskId, 'g2c')
            yield* Ref.update(saved, (snapshot) => ({
              ...snapshot,
              projects: Arr.map(snapshot.projects, (project) => ({
                ...project,
                pieces: Arr.map(project.pieces, (piece) => ({
                  ...piece,
                  tasks: Arr.map(piece.tasks, (task) => (task.id === taskId ? { ...task, done: true } : task)),
                })),
              })),
            }))
            return { taskId, done: true }
          }),
      })
    )
    const play = yield* playAt('/projects/garden?piece=g2', api)
    const drawer = dialog('Bed 1 — front-left')
    const check = HtmlLocator.role('checkbox', { name: 'Plant out the perennials' })
    yield* play.expect(drawer).toHaveCount(1)
    yield* play.expect(check).toBeChecked(false)
    yield* play.click(check)
    yield* play.expect(check).toBeChecked()
    yield* play.expect(Locator.inside(drawer, exact('3/4'))).toHaveCount(1)
    yield* play.expect(exact('☑ 3/4')).toHaveCount(1)
    yield* play.fire(drawer, 'cancel')
    yield* play.expect(drawer).toBeAbsent()
  })
)

const updatePiece = (snapshot: PlannerSnapshot, pieceId: string, update: (piece: PlannerPiece) => PlannerPiece) => ({
  ...snapshot,
  projects: Arr.map(snapshot.projects, (project) => ({
    ...project,
    pieces: Arr.map(project.pieces, (piece) => (piece.id === pieceId ? update(piece) : piece)),
  })),
})

it.effect('adds, edits, and deletes a task even when the checklist starts empty', () =>
  Effect.gen(function* () {
    const saved = yield* Ref.make(demoPlannerSnapshot)
    const task = { id: 'tag-beds', pieceId: 'g4', label: 'Label the beds', done: false, sortOrder: 0 }
    const revised = { ...task, label: 'Label the seedlings' }
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () => Ref.get(saved),
        'planner.addTask': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, { pieceId: task.pieceId, label: task.label })
            yield* Ref.update(saved, (snapshot) =>
              updatePiece(snapshot, task.pieceId, (piece) => ({ ...piece, tasks: [task] }))
            )
            return task
          }),
        'planner.updateTask': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, { taskId: task.id, label: revised.label })
            yield* Ref.update(saved, (snapshot) =>
              updatePiece(snapshot, task.pieceId, (piece) => ({ ...piece, tasks: [revised] }))
            )
            return revised
          }),
        'planner.deleteTask': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, { taskId: task.id })
            yield* Ref.update(saved, (snapshot) =>
              updatePiece(snapshot, task.pieceId, (piece) => ({ ...piece, tasks: [] }))
            )
            return write
          }),
      })
    )
    const play = yield* playAt('/projects/garden?piece=g4', api)
    const add = HtmlLocator.label('Add a task')
    yield* play.type(add, task.label)
    yield* play.submit(add)
    yield* play.expect(add).toHaveValue('')
    yield* play.expect(HtmlLocator.role('checkbox', { name: task.label })).toBeChecked(false)
    yield* play.click(button(`Edit task: ${task.label}`))
    const label = HtmlLocator.label('Task label')
    yield* play.expect(label).toHaveValue(task.label)
    yield* play.type(label, revised.label)
    yield* play.click(button('Save'))
    yield* play.expect(HtmlLocator.role('checkbox', { name: revised.label })).toBeChecked(false)
    yield* play.click(button(`Delete task: ${revised.label}`))
    yield* play.expect(exact(revised.label)).toBeAbsent()
  })
)

it.effect('updates a piece status and clears its soft gate', () =>
  Effect.gen(function* () {
    const saved = yield* Ref.make(demoPlannerSnapshot)
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () => Ref.get(saved),
        'planner.updatePiece': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, {
              pieceId: 'g4',
              title: 'Bed 3 — walkway strip',
              status: 'in-progress',
              effort: 'day',
              cost: 280,
              gate: null,
              schedule: null,
              summary: null,
            })
            const piece: PlannerPiece = {
              id: 'g4',
              projectId: 'garden',
              title: 'Bed 3 — walkway strip',
              status: 'in-progress',
              effort: 'day',
              cost: 280,
              tasks: [],
              docIds: [],
            }
            yield* Ref.update(saved, (snapshot) => updatePiece(snapshot, piece.id, () => piece))
            return piece
          }),
      })
    )
    const play = yield* playAt('/projects/garden?piece=g4', api)
    yield* play.click(button('Edit piece'))
    const gate = HtmlLocator.label('Soft gate')
    yield* play.expect(gate).toHaveValue('garage is full')
    yield* play.change(HtmlLocator.role('combobox', { name: 'Status' }), 'in-progress')
    yield* play.type(gate, '')
    yield* play.click(button('Save'))
    yield* play.expect(exact('Held — garage is full')).toBeAbsent()
    yield* play.click(button('Edit piece'))
    yield* play.expect(HtmlLocator.role('combobox', { name: 'Status' })).toHaveValue('in-progress')
    yield* play.expect(gate).toHaveValue('')
  })
)

it.effect.each([
  { url: '/documents', projectId: '' },
  { url: '/projects/garden', projectId: 'garden' },
])('creates and opens a document from $url', ({ url, projectId }) =>
  Effect.gen(function* () {
    const saved = yield* Ref.make(demoPlannerSnapshot)
    const fields = { title: 'Seed inventory', kind: 'Reference', body: 'For next spring', bullets: ['Peas', 'Dill'] }
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () => Ref.get(saved),
        'planner.createDoc': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, projectId === '' ? fields : { ...fields, projectId })
            const doc = { ...write, ...fields, id: 'new-inventory', updated: 'Just now', blocks: [] }
            yield* Ref.update(saved, (snapshot) => ({ ...snapshot, docs: Arr.append(snapshot.docs, doc) }))
            return doc
          }),
      })
    )
    const play = yield* playAt(url, api)
    yield* play.click(button('+ New document'))
    yield* play.expect(HtmlLocator.role('combobox', { name: 'Project' })).toHaveValue(projectId)
    yield* play.type(HtmlLocator.label('Title'), fields.title)
    yield* play.type(HtmlLocator.label('Kind'), fields.kind)
    yield* play.type(HtmlLocator.label('Body'), fields.body)
    yield* play.type(HtmlLocator.label('Bullets (one per line)'), 'Peas\n\nDill')
    yield* play.click(button('Create document'))
    yield* play.expect(HtmlLocator.role('heading', { name: fields.title })).toHaveCount(1)
    yield* play.expect(HtmlLocator.role('link', { name: /Seed inventory/u })).toHaveAttribute('aria-current', 'page')
    yield* play.expect(exact(fields.body)).toHaveCount(1)
  })
)

it.effect('toggles a document todo, preserves blocks for metadata edits, then replaces and deletes the document', () =>
  Effect.gen(function* () {
    const doc: PlannerDoc = {
      id: 'seed-plan',
      projectId: 'garden',
      title: 'Seed plan',
      kind: 'Note',
      updated: 'Today',
      body: '',
      bullets: ['Water'],
      blocks: [
        PlannerDocBlock.cases.heading.make({ text: 'Seed plan heading' }),
        PlannerDocBlock.cases.paragraph.make({ text: 'A plan for the spring.' }),
        PlannerDocBlock.cases.todo.make({ items: [{ id: 'pick-seeds', label: 'Pick seeds', done: false }] }),
      ],
    }
    const checked: PlannerDoc = {
      ...doc,
      blocks: Arr.map(doc.blocks, (block) =>
        PlannerDocBlock.guards.todo(block)
          ? { ...block, items: Arr.map(block.items, (item) => ({ ...item, done: true })) }
          : block
      ),
    }
    const saved = yield* Ref.make<ReadonlyArray<PlannerDoc>>([doc])
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () => Ref.get(saved).pipe(Effect.map((docs) => ({ ...demoPlannerSnapshot, docs }))),
        'planner.toggleDocTodo': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, { docId: doc.id, itemId: 'pick-seeds' })
            yield* Ref.set(saved, [checked])
            return checked
          }),
        'planner.updateDoc': ({ docId, projectId, ...changes }) =>
          Effect.gen(function* () {
            assert.strictEqual(docId, doc.id)
            assert.strictEqual(projectId, null)
            if (changes.body === undefined) {
              assert.deepStrictEqual(changes, { title: 'Spring seeds', kind: 'Note' })
            } else {
              assert.deepStrictEqual(changes, {
                title: 'Spring seeds',
                kind: 'Note',
                body: 'Plant in April.',
                bullets: ['Water'],
                blocks: [],
              })
            }
            const { projectId: _projectId, ...unlinked } = checked
            const updated = { ...unlinked, ...changes }
            yield* Ref.set(saved, [updated])
            return updated
          }),
        'planner.deleteDoc': (write) =>
          Effect.gen(function* () {
            assert.deepStrictEqual(write, { docId: doc.id })
            yield* Ref.set(saved, [])
            return write
          }),
      })
    )
    const play = yield* playAt('/documents?doc=seed-plan', api)
    const todo = button('Pick seeds')
    yield* play.expect(todo).toHaveAttribute('aria-pressed', 'false')
    yield* play.click(todo)
    yield* play.expect(todo).toHaveAttribute('aria-pressed', 'true')
    yield* play.click(button('Edit document'))
    const body = HtmlLocator.label('Body')
    yield* play.expect(body).toHaveValue('Seed plan heading\n\nA plan for the spring.')
    yield* play.type(HtmlLocator.label('Title'), 'Spring seeds')
    yield* play.change(HtmlLocator.role('combobox', { name: 'Project' }), '')
    yield* play.click(button('Save document'))
    yield* play.expect(HtmlLocator.role('heading', { name: 'Spring seeds' })).toHaveCount(1)
    yield* play.expect(todo).toHaveAttribute('aria-pressed', 'true')
    yield* play.click(button('Edit document'))
    yield* play.type(body, 'Plant in April.')
    yield* play.click(button('Save document'))
    yield* play.expect(exact('Plant in April.')).toHaveCount(1)
    yield* play.expect(todo).toBeAbsent()
    yield* play.click(button('Delete document'))
    yield* play.expect(exact('No documents yet.')).toHaveCount(1)
  })
)

it.effect('opens capture with Ctrl+N and sends the draft to the selected project over RPC', () =>
  Effect.gen(function* () {
    const api = plannerTestApi(
      Effect.succeed({
        'planner.quickCapture': (write) =>
          Effect.sync(() => {
            assert.deepStrictEqual(write, {
              title: 'Buy mulch',
              projectId: 'leaves',
              effort: 'half-day',
              cost: 0,
              gate: 'After Friday',
              schedule: 'Saturday',
            })
            return {
              ...write,
              id: 'captured',
              projectId: 'leaves',
              effort: 'half-day',
              status: 'ready',
              tasks: [],
              docIds: [],
            }
          }),
      })
    )
    const play = yield* playAt('/projects', api)
    yield* play.keydown('document', 'n', { ctrl: true })
    const modal = dialog('Quick capture')
    yield* play.expect(modal).toHaveCount(1)
    yield* play.type(HtmlLocator.label('Title'), 'Buy mulch')
    yield* play.click(Locator.inside(modal, button('Backyard leaves')))
    yield* play.click(button('A few hrs'))
    yield* play.type(HtmlLocator.label('Cost ($)'), '0')
    yield* play.type(HtmlLocator.label('Soft gate'), 'After Friday')
    yield* play.type(HtmlLocator.label('Schedule'), 'Saturday')
    yield* play.submit(HtmlLocator.label('Title'))
    yield* play.expect(modal).toBeAbsent()
  })
)

it.effect('changes leverage over RPC and switches the chart series', () =>
  Effect.gen(function* () {
    const money = yield* Ref.make(demoPlannerSnapshot.money)
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () =>
          Ref.get(money).pipe(Effect.map((current) => ({ ...demoPlannerSnapshot, money: current }))),
        'planner.setLeverage': ({ spread }) =>
          Effect.gen(function* () {
            assert.strictEqual(spread, true)
            yield* Ref.update(money, (current) => ({ ...current, leverageSpread: spread }))
            return { leverageSpread: spread }
          }),
      })
    )
    const play = yield* playAt('/money', api)
    yield* play.expect(HtmlLocator.role('img', { name: /pay cash.*Sep: \$34,690/u })).toHaveCount(1)
    yield* play.click(button('Spread over time'))
    yield* play.expect(button('Spread over time')).toHaveAttribute('aria-pressed', 'true')
    yield* play.expect(HtmlLocator.role('img', { name: /spread over time.*Sep: \$1,280/u })).toHaveCount(1)
  })
)

it.effect('opens the project returned by the duplicate RPC', () =>
  Effect.gen(function* () {
    const projects = yield* Ref.make(demoPlannerSnapshot.projects)
    const [garden] = demoPlannerSnapshot.projects
    assert.isDefined(garden)
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () =>
          Ref.get(projects).pipe(Effect.map((current) => ({ ...demoPlannerSnapshot, projects: current }))),
        'planner.duplicateProject': ({ projectId, name }) =>
          Effect.gen(function* () {
            assert.strictEqual(projectId, 'garden')
            assert.strictEqual(name, 'Side garden')
            const copy = { ...garden, id: 'side-garden', name: 'Side garden', pieces: [] }
            yield* Ref.update(projects, (current) => Arr.append(current, copy))
            return copy
          }),
      })
    )
    const play = yield* playAt('/projects', api)
    yield* play.click(HtmlLocator.role('button', { name: /New — duplicate & tweak/u }))
    yield* play.type(HtmlLocator.label('New project name (optional)'), 'Side garden')
    yield* play.click(button('Duplicate project'))
    yield* play.expect(HtmlLocator.role('heading', { name: 'Side garden' })).toHaveCount(1)
    yield* play.expect(dialog('Duplicate a project')).toBeAbsent()
  })
)

// ast-grep-ignore: no-it-live -- The in-memory HTTP handler still delivers streamed chunks through real Web Streams I/O.
it.live('refetches the snapshot when a live change arrives', () =>
  Effect.gen(function* () {
    const changed = yield* Deferred.make<void>()
    const saved = yield* Ref.make(demoPlannerSnapshot)
    const api = plannerTestApi(
      Effect.succeed({
        'planner.getSnapshot': () => Ref.get(saved),
        'planner.subscribe': () =>
          Stream.concat(
            changed.pipe(Deferred.await, Effect.as(PlannerChange.make({ scope: 'planner' })), Stream.fromEffect),
            Stream.never
          ),
      })
    )
    const play = yield* playAt('/money', api)
    yield* play.expect(exact('$48,200')).toHaveCount(1)
    yield* Ref.update(saved, (snapshot) => ({ ...snapshot, money: { ...snapshot.money, cashOnHand: 41_000 } }))
    yield* Deferred.succeed(changed, undefined)
    const updated = yield* play
      .expect(exact('$41,000'))
      .toHaveCount(1)
      .pipe(
        Effect.exit,
        Effect.repeat({
          schedule: Schedule.spaced('10 millis'),
          times: 20,
          until: Exit.isSuccess,
        })
      )
    yield* updated
  })
)
