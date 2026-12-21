import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { describe } from 'vitest'

import {
  ALL_MOVES,
  ao5Ms,
  appendSolve,
  applyMove,
  applyMoves,
  applyParsedMove,
  cubeSize,
  parseMoveToken,
  PUZZLE_2X2,
  solvedCube,
  bestSolveMs,
  defaultProgress,
  formatDurationMs,
  generateScramble,
  generateScrambleFromSeed,
  getCoachStep,
  incrementDrillRep,
  invertMove,
  invertMoves,
  isCubeSolved,
  markLessonComplete,
  meanSolveMs,
  parseMoves,
  autoFillRemainingColor,
  SOLVED_CUBE,
  SUNE_MOVES,
  T_PERM_MOVES,
  validateCubeState,
} from '../src/index.js'

describe('2x2 cube move algebra', () => {
  it('satisfies M^4 = identity and M * M^-1 = identity for all 18 moves', () => {
    for (const move of ALL_MOVES) {
      const once = applyMove(SOLVED_CUBE, move)
      assert.strictEqual(isCubeSolved(once), false)

      const fourTimes = applyMoves(SOLVED_CUBE, [move, move, move, move])
      assert.deepStrictEqual(fourTimes, SOLVED_CUBE)

      const undone = applyMoves(SOLVED_CUBE, [move, invertMove(move)])
      assert.deepStrictEqual(undone, SOLVED_CUBE)
    }
  })

  it('satisfies classic 2x2 algorithm orders (Sexy Move=6, Sune=6, T-Perm=2)', () => {
    const sexy = ['R', 'U', "R'", "U'"] as const
    const after6Sexy = applyMoves(SOLVED_CUBE, [...sexy, ...sexy, ...sexy, ...sexy, ...sexy, ...sexy])
    assert.deepStrictEqual(after6Sexy, SOLVED_CUBE)

    const after6Sune = applyMoves(SOLVED_CUBE, [
      ...SUNE_MOVES,
      ...SUNE_MOVES,
      ...SUNE_MOVES,
      ...SUNE_MOVES,
      ...SUNE_MOVES,
      ...SUNE_MOVES,
    ])
    assert.deepStrictEqual(after6Sune, SOLVED_CUBE)

    const after2TPerm = applyMoves(SOLVED_CUBE, [...T_PERM_MOVES, ...T_PERM_MOVES])
    assert.deepStrictEqual(after2TPerm, SOLVED_CUBE)
  })

  it.effect('parses move sequences and rejects invalid tokens', () =>
    Effect.gen(function* () {
      const parsed = yield* parseMoves("R U R' U2 F'")
      assert.deepStrictEqual(parsed, ['R', 'U', "R'", 'U2', "F'"])

      const roundTrip = applyMoves(SOLVED_CUBE, [...parsed, ...invertMoves(parsed)])
      assert.deepStrictEqual(roundTrip, SOLVED_CUBE)

      const invalid = yield* Effect.exit(parseMoves('R X U'))
      assert.strictEqual(invalid._tag, 'Failure')
    })
  )

  it.effect('generates valid scrambles via Effect Random', () =>
    Effect.gen(function* () {
      const scramble = yield* generateScramble(10)
      assert.strictEqual(scramble.length, 10)
      const scrambled = applyMoves(SOLVED_CUBE, scramble)
      assert.strictEqual(scrambled.length, 24)
    })
  )
})

describe('Beginner Layer-by-Layer Coach', () => {
  it('solves 100 deterministic random 2x2 scrambles step by step', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const scramble = generateScrambleFromSeed({ seed, length: 11 })
      let state = applyMoves(SOLVED_CUBE, scramble)
      let steps = 0

      while (!isCubeSolved(state) && steps < 20) {
        const coach = getCoachStep(state)
        assert.isTrue(coach.moves.length > 0, `Expected moves for seed ${seed}, stage ${coach.stage}`)
        state = applyMoves(state, coach.moves)
        steps += 1
      }

      assert.strictEqual(isCubeSolved(state), true, `Seed ${seed} did not solve within 20 steps`)
    }
  })

  it('classifies OLL Sune, Anti-Sune, PLL Headlights, and populates teaching fields and highlightIndices', () => {
    // Inverse of Sune produces the Sune OLL case
    const suneCase = applyMoves(SOLVED_CUBE, invertMoves(SUNE_MOVES))
    const suneStep = getCoachStep(suneCase)
    assert.strictEqual(suneStep.stage, 'yellow-face')
    assert.strictEqual(suneStep.patternId, 'oll-sune')
    assert.strictEqual(suneStep.algorithmName, 'Sune')
    assert.strictEqual(suneStep.highlightIndices.length, 4)

    // Applying Sune once from solved produces Anti-Sune (1 yellow on top)
    const antiSuneCase = applyMoves(SOLVED_CUBE, SUNE_MOVES)
    const antiStep = getCoachStep(antiSuneCase)
    assert.strictEqual(antiStep.stage, 'yellow-face')
    assert.strictEqual(antiStep.patternId, 'oll-antisune')
    assert.strictEqual(antiStep.highlightIndices.length, 4)

    // Inverse of T-Perm produces Adjacent Headlights PLL
    const pllAdj = applyMoves(SOLVED_CUBE, invertMoves(T_PERM_MOVES))
    const pllStep = getCoachStep(pllAdj)
    assert.strictEqual(pllStep.stage, 'final-corners')
    assert.strictEqual(pllStep.patternId, 'pll-adjacent')
    assert.strictEqual(pllStep.highlightIndices.length, 2)
  })
})

describe('Progress and solve statistics', () => {
  it('computes best, mean, Ao5, and lesson/drill updates', () => {
    let progress = defaultProgress(100)
    progress = markLessonComplete(progress, 'notation', 200)
    progress = markLessonComplete(progress, 'notation', 250)
    assert.deepStrictEqual(progress.completedLessons, ['notation'])

    progress = incrementDrillRep(progress, 'sune', 300)
    assert.strictEqual(progress.drillReps.sune, 1)

    const times = [12_000, 9500, 11_000, 8200, 10_500]
    for (const [idx, durationMs] of times.entries()) {
      progress = appendSolve(
        progress,
        { id: `s-${idx}`, scramble: "R U R'", durationMs, createdAtMs: 400 + idx, dnf: false },
        400 + idx
      )
    }

    assert.deepStrictEqual(bestSolveMs(progress.solves), Option.some(8200))
    assert.deepStrictEqual(meanSolveMs(progress.solves), Option.some(10_240))
    // Drop 8200 and 12000 -> mean(9500, 10500, 11000) = 10333
    assert.deepStrictEqual(ao5Ms(progress.solves), Option.some(10_333))
    assert.strictEqual(formatDurationMs(9540), '9.54s')
    assert.strictEqual(formatDurationMs(65_200), '1:05.20')
  })
})

describe('2x2 cube state validation and auto-fill', () => {
  it('accepts solved and randomly scrambled cubes', () => {
    assert.deepStrictEqual(validateCubeState(SOLVED_CUBE), { valid: true })
    const scrambled = applyMoves(SOLVED_CUBE, generateScrambleFromSeed({ seed: 77, length: 11 }))
    assert.deepStrictEqual(validateCubeState(scrambled), { valid: true })
  })

  it('rejects wrong color counts and twisted corner parity', () => {
    const badCount = Arr.map(SOLVED_CUBE, (color, idx) => (idx === 0 ? 'W' : color))
    assert.strictEqual(validateCubeState(badCount).valid, false)

    // Twist corner UFR (indices 3, 4, 9) by 1 -> invalid twist parity
    const twisted = [...SOLVED_CUBE]
    const s3 = twisted[3]
    const s4 = twisted[4]
    const s9 = twisted[9]
    if (s3 !== undefined && s4 !== undefined && s9 !== undefined) {
      twisted[3] = s4
      twisted[4] = s9
      twisted[9] = s3
    }
    assert.strictEqual(validateCubeState(twisted).valid, false)
  })

  it('auto-fills the final remaining color when 5 colors are complete', () => {
    const partial = Arr.map(SOLVED_CUBE, (color) => (color === 'B' ? ('_' as const) : color))
    const filled = autoFillRemainingColor(partial)
    assert.deepStrictEqual(filled, Option.some(SOLVED_CUBE))
  })
})

describe('Generic NxN cube algebra (3x3 ready)', () => {
  it('supports 3x3 outer turns, wide turns (Rw), and middle slices (M/E/S) with exact group orders', () => {
    const cube3 = solvedCube(3)
    assert.strictEqual(cube3.length, 54)
    assert.strictEqual(cubeSize(cube3), 3)
    assert.strictEqual(isCubeSolved(cube3), true)
    assert.strictEqual(PUZZLE_2X2.size, 2)

    // Sexy Move (R U R' U') has order 6 on 3x3 too
    const sexy: ReadonlyArray<'R' | 'U' | "R'" | "U'"> = ['R', 'U', "R'", "U'"]
    const after6 = applyMoves(cube3, [...sexy, ...sexy, ...sexy, ...sexy, ...sexy, ...sexy])
    assert.deepStrictEqual(after6, cube3)

    // Wide turn Rw and middle slices M/E/S all have order 4 on 3x3
    for (const token of ['Rw', 'M', 'E', 'S']) {
      const parsed = parseMoveToken(token)
      assert.strictEqual(Option.isSome(parsed), true)
      if (Option.isSome(parsed)) {
        let cur = cube3
        for (let i = 0; i < 4; i++) {
          cur = applyParsedMove(cur, parsed.value)
        }
        assert.deepStrictEqual(cur, cube3)
      }
    }
  })
})
