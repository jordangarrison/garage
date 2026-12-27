import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { assert, it } from '@effect/vitest'
import { GuidedSolve, applyMoves, applyMove, solvedCube, defaultProgress, markLessonComplete } from '@garage/cube'
import { ApplyTheme } from '@garage/theme'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { describe } from 'vitest'

import { SolveBookmark, LoadSyncSession, SyncCompleteLesson } from '../src/api.js'
import { App } from '../src/App.js'
import { ScanCube } from '../src/camera.js'

describe('CubeCoachApp UI', () => {
  it.effect('renders the 3D cube, steps through lessons, switches to Guided Solve, and matches a real cube', () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(App, { initialSeed: 42 })
      scene.resolve(ApplyTheme, undefined)
      scene.resolve(LoadSyncSession, {
        auth: { syncCode: '', authenticated: false, hasPin: false },
        progress: null,
      })

      const nextMoveBtn = HtmlLocator.role('button', { name: 'Next Move' })
      scene.click(nextMoveBtn)

      const coachTab = HtmlLocator.role('button', { name: '2. Guided Solve' })
      scene.click(coachTab)

      const applyNextBtn = HtmlLocator.role('button', { name: 'Apply Next Move (.)' })
      scene.click(applyNextBtn)

      const netBtn = HtmlLocator.role('button', { name: '2D Net' })
      scene.click(netBtn)
      scene.expect(HtmlLocator.role('button', { name: 'Hide 2D Net' })).toHaveAttribute('type', 'button')

      const themeBtn = HtmlLocator.role('button', { name: 'Theme: System. Switch to Light' })
      scene.click(themeBtn)
      scene.resolve(ApplyTheme, undefined)
      scene
        .expect(HtmlLocator.role('button', { name: 'Theme: Light. Switch to Dark' }))
        .toHaveAttribute('type', 'button')

      // Open Match My Cube painter, load solved state, and apply back to Guided Solve
      const matchBtn = HtmlLocator.role('button', { name: 'Match My Cube (M)' })
      scene.click(matchBtn)
      const startSolvedBtn = HtmlLocator.role('button', { name: 'Start Solved' })
      scene.click(startSolvedBtn)
      const solveMyCubeBtn = HtmlLocator.role('button', { name: 'Solve My Cube →' })
      scene.click(solveMyCubeBtn)
      scene.expect(HtmlLocator.role('button', { name: 'Match My Cube (M)' })).toHaveAttribute('type', 'button')
    })
  )

  it.effect('solves a scrambled cube completely when clicking Apply Next Move one move at a time', () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(App, { initialSeed: 7 })
      scene.resolve(ApplyTheme, undefined)
      scene.resolve(LoadSyncSession, {
        auth: { syncCode: '', authenticated: false, hasPin: false },
        progress: null,
      })

      scene.click(HtmlLocator.role('button', { name: '2. Guided Solve' }))
      const nextBtn = HtmlLocator.role('button', { name: 'Apply Next Move (.)' })

      // Step one move at a time; must reach Cube Solved! without looping
      for (let i = 0; i < 80; i++) {
        const heading = scene.query(HtmlLocator.role('heading', { name: 'Cube Solved!' }))
        if (heading !== undefined) {
          break
        }
        scene.click(nextBtn)
      }

      scene.expect(HtmlLocator.role('heading', { name: 'Cube Solved!' })).toHaveText('Cube Solved!')
    })
  )

  it.effect('supports Shift+key prime turns, period/comma stepping in Guided Solve, and all 18 face buttons', () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(App, { initialSeed: 12 })
      scene.resolve(ApplyTheme, undefined)
      scene.resolve(LoadSyncSession, {
        auth: { syncCode: '', authenticated: false, hasPin: false },
        progress: null,
      })

      scene.click(HtmlLocator.role('button', { name: '2. Guided Solve' }))
      scene.click(HtmlLocator.role('button', { name: 'Reset Solved' }))
      scene.expect(HtmlLocator.role('heading', { name: 'Cube Solved!' })).toHaveText('Cube Solved!')

      // All 18 face buttons exist (including B, B', B2, D', D2, L2)
      scene.expect(HtmlLocator.role('button', { name: 'B2' })).toHaveAttribute('type', 'button')
      scene.expect(HtmlLocator.role('button', { name: "D'" })).toHaveAttribute('type', 'button')

      // Press 'r' then Shift+'R' (uppercase 'R' with shift:true) -> returns to solved!
      scene.fireDocument('keydown', { key: 'r', shift: false })
      scene.fireDocument('keydown', { key: 'R', shift: true })
      scene.expect(HtmlLocator.role('heading', { name: 'Cube Solved!' })).toHaveText('Cube Solved!')

      // Step forward with 'r' and undo back with ','
      scene.fireDocument('keydown', { key: 'r', shift: false })
      scene.fireDocument('keydown', { key: ',', shift: false })
      scene.expect(HtmlLocator.role('heading', { name: 'Cube Solved!' })).toHaveText('Cube Solved!')

      // Switch to 3. Drills via '3', cycle to Sune via ']', and complete a full rep using keyboard (including u + u for U2)
      scene.fireDocument('keydown', { key: '3', shift: false })
      scene.fireDocument('keydown', { key: ']', shift: false })
      scene.fireDocument('keydown', { key: ']', shift: false })
      scene.expect(HtmlLocator.role('heading', { name: 'Sune (Yellow OLL)' })).toHaveText('Sune (Yellow OLL)')
      scene.fireDocument('keydown', { key: 'r', shift: false })
      scene.fireDocument('keydown', { key: 'u', shift: false })
      scene.fireDocument('keydown', { key: 'R', shift: true })
      scene.fireDocument('keydown', { key: 'u', shift: false })
      scene.fireDocument('keydown', { key: 'r', shift: false })
      scene.fireDocument('keydown', { key: 'u', shift: false })
      scene.fireDocument('keydown', { key: 'u', shift: false })
      scene.fireDocument('keydown', { key: 'R', shift: true })
      scene.expect(Locator.text('1/5 reps')).toHaveText('1/5 reps')
    })
  )
})

it.effect('changes cube size across all modes and keeps lesson progress separate', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(App, { initialSeed: 5 })
    scene.resolve(ApplyTheme, undefined)
    scene.resolve(LoadSyncSession, { auth: { syncCode: '', authenticated: false, hasPin: false }, progress: null })
    const click = (name: string) => scene.click(HtmlLocator.role('button', { name }))
    const heading = (name: string) => scene.expect(HtmlLocator.role('heading', { name })).toHaveText(name)
    click('3×3')
    heading('White cross')
    const move = 'F2 · Front (F) 180° half-turn'
    scene.expect(Locator.attr('class', 'move-chip move-chip--accent')).toHaveText(move)
    click('Next Move')
    const finish = 'Sequence complete. Check your cube against the finish.'
    scene.expect(Locator.inside(Locator.attr('class', 'turn-hint'), Locator.tag('p'))).toHaveText(finish)
    click('Prev')
    scene.expect(Locator.attr('class', 'move-chip move-chip--accent')).toHaveText(move)
    click('Mark Complete')
    click('2×2')
    click('Mark Complete')
    click('3×3')
    scene.expect(HtmlLocator.role('button', { name: '✓ Completed' })).toHaveAttribute('type', 'button')
    click('2. Guided Solve')
    const solved = HtmlLocator.role('heading', { name: 'Cube Solved!' })
    for (let i = 0; i < 40 && scene.query(solved) === undefined; i++) {
      click('Apply Full Step')
    }
    heading('Cube Solved!')
    click('Match My Cube (M)')
    for (const key of ['Y', 'G', 'O', 'B', 'R']) {
      scene.fireDocument('keydown', { key, shift: true })
    }
    click('Solve My Cube →')
    heading('Cube Solved!')
    click('3. Drills')
    heading('Edge placement')
    click('4. Timer')
    heading('3×3 Practice Timer')
    click('2×2')
    heading('2×2 Practice Timer')
  })
)

it.effect('keeps a late 3×3 sync response out of the 2×2 profile', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(App, { initialSeed: 7 })
    scene.resolve(ApplyTheme, undefined)
    scene.resolve(LoadSyncSession, {
      auth: { syncCode: 'tester', authenticated: true, hasPin: false },
      progress: {
        '2x2': defaultProgress(),
        '3x3': defaultProgress(),
        '4x4': defaultProgress(),
        '5x5': defaultProgress(),
      },
    })
    const click = (name: string) => scene.click(HtmlLocator.role('button', { name }))
    click('3×3')
    click('Mark Complete')
    click('2×2')
    scene.resolve(SyncCompleteLesson, markLessonComplete(defaultProgress(), 'white-cross', 1))
    scene.expect(HtmlLocator.role('button', { name: 'Mark Complete' })).toHaveAttribute('type', 'button')
    click('3×3')
    scene.expect(HtmlLocator.role('button', { name: '✓ Completed' })).toHaveAttribute('type', 'button')
  })
)

it.effect('matches a 5×5, restores a saved position, then switches to the 4×4 timer', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(App, { initialSeed: 23 })
    scene.resolve(ApplyTheme, undefined)
    scene.resolve(LoadSyncSession, { auth: { syncCode: '', authenticated: false, hasPin: false }, progress: null })
    const click = (name: string) => scene.click(HtmlLocator.role('button', { name }))
    const heading = (name: string) => scene.expect(HtmlLocator.role('heading', { name })).toHaveText(name)
    click('5×5')
    click('2. Guided Solve')
    click('Match My Cube (M)')
    for (const key of ['Y', 'G', 'O', 'B', 'R']) {
      scene.fireDocument('keydown', { key, shift: true })
    }
    click('Solve My Cube →')
    heading('Cube Solved!')
    click('2R')
    heading('Wing parity')
    click('Save my place')
    scene.resolve(SolveBookmark, null)
    click('Reset Solved')
    click('Resume saved solve')
    scene.resolve(SolveBookmark, {
      cube: applyMove(solvedCube(5), "2R'"),
      history: [],
      cursor: 0,
      algorithm: [],
      painting: null,
      rotX: -26,
      rotY: -36,
      showNet: false,
    })
    heading('Wing parity')
    click('Apply Next Move (.)')
    heading('Cube Solved!')
    click('4×4')
    click('4. Timer')
    heading('4×4 Practice Timer')
  })
)

it.effect('solves a scrambled 5×5 entered face by face without a scramble history', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(App, { initialSeed: 9 })
    scene.resolve(ApplyTheme, undefined)
    scene.resolve(LoadSyncSession, { auth: { syncCode: '', authenticated: false, hasPin: false }, progress: null })
    const click = (name: string) => scene.click(HtmlLocator.role('button', { name }))
    click('5×5')
    click('2. Guided Solve')
    click('Match My Cube (M)')
    const painted = applyMoves(solvedCube(5), ['2U', 'R', 'F2', "2B'", 'L', '2D', 'U2'])
    for (const face of [0, 2, 1, 5, 4, 3]) {
      for (let i = 0; i < 25; i++) {
        const color = painted[face * 25 + i]
        if (i !== 12 && color !== undefined) {
          scene.fireDocument('keydown', { key: Str.toLowerCase(color), shift: false })
        }
      }
    }
    click('Solve My Cube →')
    const solved = HtmlLocator.role('heading', { name: 'Cube Solved!' })
    for (let i = 0; i < 80 && scene.query(solved) === undefined; i++) {
      click('Apply Full Step')
    }
    scene.expect(solved).toHaveText('Cube Solved!')
  })
)

const connectedCoach = (initialSeed: number) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(App, { initialSeed })
    scene.resolve(ApplyTheme, undefined)
    scene.resolve(LoadSyncSession, {
      auth: { syncCode: 'tester', authenticated: true, hasPin: false },
      progress: {
        '2x2': defaultProgress(),
        '3x3': defaultProgress(),
        '4x4': defaultProgress(),
        '5x5': defaultProgress(),
      },
    })
    const click = (name: string) => scene.click(HtmlLocator.role('button', { name }))
    click('5×5')
    click('2. Guided Solve')
    const save = () =>
      Effect.gen(function* () {
        click('Save my place')
        const args = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            cloud: Schema.Literal(true),
            puzzleId: Schema.Literal('5x5'),
            solve: GuidedSolve,
          })
        )(scene.pending[0]?.command.args)
        scene.resolve(SolveBookmark, null)
        return args.solve
      })
    const resume = (solve: GuidedSolve) => {
      click('Resume saved solve')
      scene.resolve(SolveBookmark, solve)
    }
    return { scene, click, save, resume }
  })

it.effect('resumes a 5×5 mid-algorithm on another device and can undo the last turn', () =>
  Effect.gen(function* () {
    const first = yield* connectedCoach(17)
    first.click('Reset Solved')
    first.click('2U')
    first.click('2R')
    first.click('Apply Next Move (.)')
    const saved = yield* first.save()
    assert.equal(saved.cursor, 1)
    assert.equal(saved.history.length, 3)
    const second = yield* connectedCoach(23)
    second.resume(saved)
    const restored = yield* second.save()
    assert.deepEqual(restored, saved)
    second.click('Undo (,)')
    const previous = yield* second.save()
    assert.equal(previous.cursor, 0)
    assert.deepEqual(previous.history, ['2U', '2R'])
    assert.deepEqual(previous.cube, applyMoves(solvedCube(5), ['2U', '2R']))
  })
)

it.effect('resumes incomplete sticker entry at the next sticker on another device', () =>
  Effect.gen(function* () {
    const first = yield* connectedCoach(17)
    first.click('Match My Cube (M)')
    first.scene.fireDocument('keydown', { key: 'g', shift: false })
    const saved = yield* first.save()
    assert.equal(saved.painting?.position, 1)
    const second = yield* connectedCoach(23)
    second.resume(saved)
    const restored = yield* second.save()
    assert.deepEqual(restored, saved)
    second.scene.fireDocument('keydown', { key: 'b', shift: false })
    const next = yield* second.save()
    assert.equal(next.painting?.position, 2)
    assert.equal(next.painting?.stickers[0], 'G')
    assert.equal(next.painting?.stickers[1], 'B')
  })
)

it.effect('keeps a guided solve until a valid scan is confirmed', () =>
  Effect.gen(function* () {
    const { scene, click, save } = yield* connectedCoach(19)
    const before = yield* save()
    click('Scan My Cube')
    scene.resolve(ScanCube, null)
    const afterCancel = yield* save()
    assert.deepEqual(afterCancel, before)
    click('Scan My Cube')
    scene.resolve(ScanCube, solvedCube(5))
    click('Cancel')
    const afterReview = yield* save()
    assert.deepEqual(afterReview.cube, before.cube)
    click('Scan My Cube')
    scene.resolve(ScanCube, solvedCube(5))
    click('Solve My Cube →')
    const confirmed = yield* save()
    assert.deepEqual(confirmed.cube, solvedCube(5))
    assert.deepEqual(confirmed.history, [])
  })
)

it.effect('predicts a cross edge destination, then practices the lesson from memory with a setup', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(App, { initialSeed: 23 })
    scene.resolve(ApplyTheme, undefined)
    scene.resolve(LoadSyncSession, { auth: { syncCode: '', authenticated: false, hasPin: false }, progress: null })
    const click = (name: string) => scene.click(HtmlLocator.role('button', { name }))
    click('3×3')
    click('Predict first')
    click('Predict Bottom')
    scene
      .expect(Locator.text('Correct! It finishes on the Bottom face.'))
      .toHaveText('Correct! It finishes on the Bottom face.')
    click('Show comparison')
    click('Practice this skill')
    click('Next case')
    click('Try from memory')
    click('F2')
    scene
      .expect(Locator.text('Try another turn or show the sequence.'))
      .toHaveText('Try another turn or show the sequence.')
    click('U')
    click("F'")
    click('F')
    scene.expect(Locator.text('From memory · 1 of 2 turns')).toHaveText('From memory · 1 of 2 turns')
    click("F'")
    scene.expect(Locator.text('1/5 reps')).toHaveText('1/5 reps')
    click('U')
    click('F2')
    scene.expect(Locator.text('2/5 reps')).toHaveText('2/5 reps')
  })
)

it.effect('opens a prefilled physical checkpoint and preserves the expected solve when cancelled', () =>
  Effect.gen(function* () {
    const { click, save } = yield* connectedCoach(17)
    click('Reset Solved')
    click('2U')
    click('2R')
    click('Apply Full Step')
    const before = yield* save()
    click('Mine looks different')
    const correction = yield* save()
    assert.deepEqual(correction.painting?.stickers, before.cube)
    click('Cancel')
    click('Mine matches')
    const after = yield* save()
    assert.deepEqual(after.cube, before.cube)
    assert.deepEqual(after.history, before.history)
  })
)

const button = (name: string) => HtmlLocator.role('button', { name })

it.effect('shows a named progression, keeps it open through turns and protects recall drills', () =>
  Effect.gen(function* () {
    const { scene, click } = yield* connectedCoach(17)
    click('1. Learn')
    scene.expect(button('Show moves for Wing parity')).toHaveAttribute('aria-expanded', 'false')
    click('Show moves for Wing parity')
    scene.expect(HtmlLocator.role('group', { name: 'Wing parity' })).toHaveText('2R')
    click('Next Move')
    scene.expect(button('Hide moves for Wing parity')).toHaveAttribute('aria-expanded', 'true')
    click('Prev')
    click('Hide moves for Wing parity')
    click('2. Guided Solve')
    click('Reset Solved')
    click('2R')
    click('Show moves for Wing parity')
    click('Apply Next Move (.)')
    assert.isUndefined(scene.query(button('Hide moves for Wing parity')))
    click('3. Drills')
    click('Show moves for Wing parity')
    click('Try from memory')
    assert.isUndefined(scene.query(HtmlLocator.role('group', { name: 'Wing parity' })))
    click('Show sequence')
    scene.expect(button('Hide moves for Wing parity')).toHaveAttribute('aria-expanded', 'true')
  })
)
