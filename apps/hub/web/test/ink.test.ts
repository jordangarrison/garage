import { assert, it } from '@effect/vitest'
import { DayNoteWrite } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { describe } from 'vitest'

import {
  INK_SCENE_ASPECT_RATIO,
  INK_SCENE_HEIGHT,
  INK_SCENE_WIDTH,
  appendInkPoint,
  commitInkStroke,
  denormalizeInkPoint,
  inkCanvasLayoutStyle,
  inkPointFromScenePointer,
  normalizeInkPoint,
  shouldAcceptPointer,
  strokesToCanvasShapes,
  toDayNoteWrite,
  undoInkStroke,
} from '../src/ink.js'

describe('ink scratchpad normalization and rendering', () => {
  it('clamps and normalizes canvas points to [0, 1] and denormalizes cleanly', () => {
    assert.strictEqual(INK_SCENE_WIDTH / INK_SCENE_HEIGHT, 9 / 4)
    assert.strictEqual(INK_SCENE_ASPECT_RATIO, '720 / 320')
    assert.deepStrictEqual(inkCanvasLayoutStyle, {
      display: 'block',
      width: '100%',
      height: 'auto',
      aspectRatio: '720 / 320',
    })
    assert.deepStrictEqual(inkPointFromScenePointer({ x: 360, y: 160 }), { x: 0.5, y: 0.5 })
    assert.deepStrictEqual(inkPointFromScenePointer({ x: 0, y: 320 }), { x: 0, y: 1 })
    assert.deepStrictEqual(normalizeInkPoint({ x: 360, y: 160, width: INK_SCENE_WIDTH, height: INK_SCENE_HEIGHT }), {
      x: 0.5,
      y: 0.5,
    })
    assert.deepStrictEqual(normalizeInkPoint({ x: -20, y: 999, width: INK_SCENE_WIDTH, height: INK_SCENE_HEIGHT }), {
      x: 0,
      y: 1,
    })
    assert.deepStrictEqual(denormalizeInkPoint({ point: { x: 0.5, y: 0.25 }, width: 800, height: 400 }), {
      x: 400,
      y: 100,
    })
    // Legacy pixel coordinates above 1 are preserved safely inside bounds
    assert.deepStrictEqual(denormalizeInkPoint({ point: { x: 120, y: 80 }, width: 800, height: 400 }), {
      x: 120,
      y: 80,
    })
  })

  it('filters tiny jitter, commits non-empty strokes, and undoes cleanly', () => {
    const first = appendInkPoint({ stroke: [], point: { x: 0.2, y: 0.2 } })
    const jitter = appendInkPoint({ stroke: first, point: { x: 0.2001, y: 0.2001 } })
    assert.strictEqual(Arr.length(jitter), 1)

    const moved = appendInkPoint({ stroke: jitter, point: { x: 0.35, y: 0.4 } })
    assert.strictEqual(Arr.length(moved), 2)

    const committed = commitInkStroke({ strokes: [], activeStroke: moved })
    assert.strictEqual(Arr.length(committed), 1)
    assert.strictEqual(Arr.length(commitInkStroke({ strokes: committed, activeStroke: [] })), 1)
    assert.strictEqual(Arr.length(undoInkStroke(committed)), 0)
  })

  it('enforces stylus palm rejection when penOnly is enabled', () => {
    assert.isTrue(shouldAcceptPointer({ penOnly: false, pointerType: 'touch' }))
    assert.isTrue(shouldAcceptPointer({ penOnly: false, pointerType: 'mouse' }))
    assert.isTrue(shouldAcceptPointer({ penOnly: false, pointerType: 'pen' }))

    assert.isTrue(shouldAcceptPointer({ penOnly: true, pointerType: 'pen' }))
    assert.isFalse(shouldAcceptPointer({ penOnly: true, pointerType: 'touch' }))
    assert.isFalse(shouldAcceptPointer({ penOnly: true, pointerType: 'mouse' }))
  })

  it.effect('serializes to schema-valid DayNoteWrite and builds canvas shapes for studio and E-Ink modes', () =>
    Effect.gen(function* () {
      const strokes = commitInkStroke({
        strokes: commitInkStroke({ strokes: [], activeStroke: [{ x: 0.1, y: 0.1 }] }),
        activeStroke: [
          { x: 0.2, y: 0.3 },
          { x: 0.6, y: 0.5 },
        ],
      })
      const payload = toDayNoteWrite({ text: 'Pick up groceries at 5pm', strokes })
      const decoded = yield* Schema.decodeEffect(DayNoteWrite)(payload)
      assert.strictEqual(decoded.text, 'Pick up groceries at 5pm')
      assert.strictEqual(Arr.length(decoded.strokes), 2)

      const studioShapes = strokesToCanvasShapes({
        strokes: decoded.strokes,
        activeStroke: [],
        options: {
          width: INK_SCENE_WIDTH,
          height: INK_SCENE_HEIGHT,
          background: '#FFFDF9',
          guideColor: '#EDE7DC',
          inkColor: '#18181B',
          strokeWidth: 2.6,
          showGuides: true,
        },
      })
      // 1 backdrop + 7 ruled guide lines (320 / 40 - 1) + 1 dot circle + 1 path = 10 shapes
      assert.strictEqual(Arr.length(studioShapes), 10)

      const einkShapes = strokesToCanvasShapes({
        strokes: decoded.strokes,
        activeStroke: [],
        options: {
          width: INK_SCENE_WIDTH,
          height: INK_SCENE_HEIGHT,
          background: '#FFFFFF',
          guideColor: '#FFFFFF',
          inkColor: '#000000',
          strokeWidth: 3.2,
          showGuides: false,
        },
      })
      // 1 backdrop + 0 guides + 1 dot circle + 1 path = 3 shapes
      assert.strictEqual(Arr.length(einkShapes), 3)
    })
  )
})
