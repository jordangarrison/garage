import { assert, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Rec from 'effect/Record'

import {
  applyMove,
  applyMoves,
  practiceCase,
  practiceForLesson,
  PUZZLES,
  solvedCube,
  traceSequence,
} from '../src/index.js'

for (const puzzle of Rec.values(PUZZLES)) {
  const { size, curriculum, validator } = puzzle
  it(`tracks one sticker through every ${size}×${size} lesson and links it to the matching drill`, () => {
    for (const lesson of curriculum.lessons) {
      assert.isTrue(
        Arr.some(
          curriculum.drills,
          (d) => d.id === practiceForLesson(lesson.id) && Arr.join(d.moves, ' ') === Arr.join(lesson.moves, ' ')
        )
      )
      let cube = lesson.demoStart
      const input = { topic: lesson.id, moves: lesson.moves }
      const initial = traceSequence({ ...input, cube, cursor: 0 })
      assert.notEqual(initial.source, initial.destination)
      for (const [cursor, move] of lesson.moves.entries()) {
        const trace = traceSequence({ ...input, cube, cursor })
        assert.deepEqual(trace.before, lesson.demoStart)
        assert.equal(trace.source, initial.source)
        assert.equal(trace.destination, initial.destination)
        assert.equal(cube[trace.current], initial.color)
        cube = applyMove(cube, move)
        assert.equal(cube[trace.next], initial.color)
      }
      assert.deepEqual(initial.after, cube)
      assert.equal(cube[initial.destination], initial.color)
    }
  })
  it(`gives each ${size}×${size} drill four distinct solvable starts`, () => {
    for (const drill of curriculum.drills) {
      const starts = Arr.makeBy(4, (variant) => {
        const example = practiceCase({ size, variant, moves: drill.moves })
        assert.isTrue(validator.validate(example.start).valid)
        assert.deepEqual(applyMoves(example.start, example.moves), solvedCube(size))
        return Arr.join(example.start, '')
      })
      assert.equal(Arr.dedupe(starts).length, 4)
    }
  })
}
