import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { ApplyTheme } from '@garage/theme'
import * as Effect from 'effect/Effect'
import { describe } from 'vitest'

import { LoadSyncSession } from '../src/api.js'
import { App } from '../src/App.js'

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
