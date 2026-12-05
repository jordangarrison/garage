import { assert, it } from '@effect/vitest'
import { DayNoteWrite } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Match from 'effect/Match'
import * as Schema from 'effect/Schema'
import { describe } from 'vitest'

import {
  INK_SCENE_ASPECT_RATIO,
  INK_SCENE_HEIGHT,
  INK_SCENE_WIDTH,
  MAX_INK_STROKES,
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

const pigment = Match.type<ReturnType<typeof strokesToCanvasShapes>[number]>().pipe(
  Match.tag('Path', (shape) => shape.stroke),
  Match.tag('Rect', 'Circle', (shape) => shape.fill),
  Match.orElse(() => undefined)
)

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

    const committed = commitInkStroke({ strokes: [], activeStroke: moved, activeColor: '#DB2777' })
    assert.strictEqual(Arr.length(committed.strokes), 1)
    assert.deepStrictEqual(committed.strokeColors, ['#DB2777'])
    assert.deepStrictEqual(commitInkStroke({ ...committed, activeStroke: [], activeColor: null }), committed)
    assert.deepStrictEqual(undoInkStroke(committed), { strokes: [], strokeColors: [] })
  })

  it('enforces stylus palm rejection when penOnly is enabled', () => {
    assert.isTrue(shouldAcceptPointer({ penOnly: false, pointerType: 'touch' }))
    assert.isTrue(shouldAcceptPointer({ penOnly: false, pointerType: 'mouse' }))
    assert.isTrue(shouldAcceptPointer({ penOnly: false, pointerType: 'pen' }))

    assert.isTrue(shouldAcceptPointer({ penOnly: true, pointerType: 'pen' }))
    assert.isFalse(shouldAcceptPointer({ penOnly: true, pointerType: 'touch' }))
    assert.isFalse(shouldAcceptPointer({ penOnly: true, pointerType: 'mouse' }))
  })

  it.effect('aligns DayNoteWrite colors through legacy edits, overflow and undo', () =>
    Effect.gen(function* () {
      const legacy = DayNoteWrite.make({ text: 'Pack a snack', strokes: [[{ x: 0.1, y: 0.1 }]] })
      const edit = commitInkStroke({ ...legacy, activeStroke: [{ x: 0.2, y: 0.3 }], activeColor: '#EA580C' })
      const decoded = yield* Schema.decodeEffect(DayNoteWrite)(toDayNoteWrite({ ...legacy, ...edit }))
      assert.strictEqual(decoded.text, legacy.text)
      assert.deepStrictEqual(decoded.strokeColors, [null, '#EA580C'])
      assert.deepStrictEqual(undoInkStroke(decoded), { strokes: legacy.strokes, strokeColors: [null] })

      const full = {
        strokes: Arr.makeBy(MAX_INK_STROKES, (index) => [{ x: index, y: 0 }] as const),
        strokeColors: Arr.makeBy(MAX_INK_STROKES, (index) => (index === 0 ? '#9333EA' : '#2563EB')),
      }
      const overflow = commitInkStroke({ ...full, activeStroke: [{ x: 0.5, y: 0.5 }], activeColor: '#16A34A' })
      assert.deepStrictEqual(overflow, {
        strokes: [...Arr.drop(full.strokes, 1), [{ x: 0.5, y: 0.5 }]],
        strokeColors: [...Arr.drop(full.strokeColors, 1), '#16A34A'],
      })
      const invalid = yield* Schema.decodeEffect(DayNoteWrite)({ ...decoded, strokeColors: ['red'] }).pipe(Effect.flip)
      assert.strictEqual(invalid._tag, 'SchemaError')
    })
  )

  it('uses each pen color for committed and active strokes, but renders only black ink on E-Ink', () => {
    const input = {
      strokes: [
        [{ x: 0.1, y: 0.1 }],
        [
          { x: 0.2, y: 0.3 },
          { x: 0.6, y: 0.5 },
        ],
        [{ x: 0.4, y: 0.4 }],
        [{ x: 0.5, y: 0.5 }],
      ] as const,
      strokeColors: ['#DB2777', '#2563EB', null],
      activeStroke: [{ x: 0.9, y: 0.3 }],
      activeColor: '#9333EA',
    }
    const options = {
      width: INK_SCENE_WIDTH,
      height: INK_SCENE_HEIGHT,
      background: '#FFFDF9',
      guideColor: '#EDE7DC',
      inkColor: '#18181B',
      strokeWidth: 2.6,
      showGuides: false,
    }
    const studio = strokesToCanvasShapes({ ...input, options })
    assert.deepStrictEqual(Arr.map(studio, pigment), ['#FFFDF9', '#DB2777', '#2563EB', '#18181B', '#18181B', '#9333EA'])

    const eink = strokesToCanvasShapes({
      ...input,
      options: { ...options, forceMonochrome: true, inkColor: '#000000', background: '#FFFFFF' },
    })
    assert.deepStrictEqual(Arr.map(eink, pigment), ['#FFFFFF', ...Arr.makeBy(5, () => '#000000')])
  })
})
