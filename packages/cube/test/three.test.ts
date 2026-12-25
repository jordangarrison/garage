import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import { describe } from 'vitest'

import {
  applyMoves,
  generateScrambleFromSeed,
  isCubeSolved,
  PUZZLE_3X3,
  solvedCube,
  defaultProgress,
  incrementDrillRep,
} from '../src/index.js'

const { coach, validator, curriculum, scrambleMoves, scrambleLength } = PUZZLE_3X3
const solved = solvedCube(3)
describe('3×3 beginner method', () => {
  it.each(Arr.range(1, 100))('solves a painted scramble from seed %i without losing earlier stages', (seed) => {
    const scramble = generateScrambleFromSeed({ seed, length: scrambleLength, pool: scrambleMoves })
    let cube = applyMoves(solved, scramble)
    let rank = 0
    for (let i = 0; i < 40 && !isCubeSolved(cube); i++) {
      assert.deepEqual(validator.validate(cube), { valid: true })
      const step = coach.getStep(cube)
      const stage = Option.getOrElse(
        Arr.findFirstIndex(coach.stages, (s) => s.id === step.stage),
        () => -1
      )
      assert.isAtLeast(stage, rank)
      rank = stage
      assert.isAbove(step.moves.length, 0)
      assert.isAbove(step.highlightIndices.length, 0)
      cube = applyMoves(cube, step.moves)
    }
    assert.deepEqual(cube, solved)
    assert.strictEqual(coach.detectStage(cube), 'solved')
  })
  it.each(curriculum.lessons)('demonstrates $title from a valid case', (lesson) => {
    assert.isTrue(validator.validate(lesson.demoStart).valid)
    assert.strictEqual(coach.detectStage(lesson.demoStart), lesson.id)
    assert.deepEqual(applyMoves(lesson.demoStart, lesson.moves), solved)
  })
  it('rejects flipped edges, corner twists, mismatched parity and moved centers', () => {
    for (const cycle of [
      [7, 19],
      [8, 9, 20],
      [19, 10],
      [4, 22],
      [9, 20],
    ]) {
      const invalid = Arr.map(solved, (color, i) => {
        const at = cycle.indexOf(i)
        return at < 0 ? color : (solved[cycle[(at + 1) % cycle.length] ?? 0] ?? color)
      })
      assert.isFalse(validator.validate(invalid).valid)
    }
  })
  it('records the first new drill on an existing profile', () => {
    assert.strictEqual(incrementDrillRep(defaultProgress(), 'middle-edges', 1).drillReps['middle-edges'], 1)
  })
})
