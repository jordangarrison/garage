import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import { describe } from 'vitest'

import {
  PUZZLE_4X4,
  PUZZLE_5X5,
  applyMoves,
  generateScrambleFromSeed,
  invertMoves,
  isCubeSolved,
  solvedCube,
  validGuidedSolve,
  GuidedSolve,
} from '../src/index.js'

for (const puzzle of [PUZZLE_4X4, PUZZLE_5X5]) {
  const { size, coach, validator, allowedMoves } = puzzle
  const solved = solvedCube(size)
  describe(puzzle.label, () => {
    it.each(Arr.range(1, 16))('solves sticker input for seed %i with no scramble history', (seed) => {
      const scramble = generateScrambleFromSeed({ seed, length: puzzle.scrambleLength, pool: puzzle.scrambleMoves })
      let cube = applyMoves(solved, scramble)
      assert.deepEqual(validator.validate(cube), { valid: true })
      for (let i = 0; i < 80 && !isCubeSolved(cube); i++) {
        const step = coach.getStep(cube)
        assert.isAbove(step.moves.length, 0)
        assert.isTrue(Arr.every(step.moves, (m) => Arr.contains(allowedMoves, m)))
        cube = applyMoves(cube, step.moves)
        assert.deepEqual(validator.validate(cube), { valid: true })
      }
      assert.deepEqual(cube, solved)
      assert.strictEqual(coach.detectStage(cube), 'solved')
    })
    it('uses reversible moves and valid lesson demonstrations', () => {
      for (const move of allowedMoves) {
        const after = applyMoves(solved, [move])
        assert.isFalse(isCubeSolved(after))
        assert.deepEqual(applyMoves(after, invertMoves([move])), solved)
      }
      for (const lesson of puzzle.curriculum.lessons) {
        assert.isTrue(validator.validate(lesson.demoStart).valid)
        assert.deepEqual(applyMoves(lesson.demoStart, lesson.moves), solved)
      }
    })
    it('rejects a reversed wing, a twisted corner and a center color imbalance', () => {
      for (const cycle of [
        [1, 5 * size * size + size - 2],
        [0, 4 * size * size, 5 * size * size + size - 1],
        [size + 1, size * size + 1],
      ]) {
        const invalid = Arr.map(solved, (color, i) => {
          const at = cycle.indexOf(i)
          return at < 0 ? color : (solved[cycle[(at + 1) % cycle.length] ?? 0] ?? color)
        })
        assert.isFalse(validator.validate(invalid).valid)
      }
    })
  })
}

it('allows a paused middle turn only with a matching puzzle and consistent move history', () => {
  const puzzle = PUZZLE_5X5
  const solve = GuidedSolve.make({
    cube: applyMoves(solvedCube(5), ['3L2']),
    history: ['3L2'],
    algorithm: ['3L2', 'U', '3L2'],
    cursor: 1,
    painting: null,
    rotX: -26,
    rotY: -36,
    showNet: false,
  })
  assert.isTrue(validGuidedSolve({ puzzle, solve }))
  assert.isFalse(validGuidedSolve({ puzzle: PUZZLE_4X4, solve }))
  assert.isFalse(validGuidedSolve({ puzzle, solve: { ...solve, cursor: 2 } }))
  assert.isFalse(validGuidedSolve({ puzzle, solve: { ...solve, history: ['R'] } }))
  assert.isFalse(
    validGuidedSolve({ puzzle, solve: { ...solve, painting: { stickers: solvedCube(5), position: 144 } } })
  )
})
