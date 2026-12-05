import { Canvas } from '@effect/ui/html'
import type { DayNoteWrite, InkPoint, InkStroke } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

export const INK_SCENE_WIDTH = 720
export const INK_SCENE_HEIGHT = 320
export const INK_SCENE_ASPECT_RATIO = `${INK_SCENE_WIDTH} / ${INK_SCENE_HEIGHT}`
export const MAX_INK_STROKES = 256
export const MAX_INK_POINTS_PER_STROKE = 4096
export const MAX_NOTE_TEXT_LENGTH = 65_536

export type InkPointValue = typeof InkPoint.Type
export type InkStrokeValue = typeof InkStroke.Type

export const INK_PEN_COLORS = [
  { label: 'Default Ink', color: null },
  { label: 'Pink', color: '#DB2777' },
  { label: 'Blue', color: '#2563EB' },
  { label: 'Green', color: '#16A34A' },
  { label: 'Orange', color: '#EA580C' },
  { label: 'Purple', color: '#9333EA' },
] as const

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000

export const normalizeInkPoint = (input: {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}): InkPointValue => {
  const safeWidth = input.width > 0 ? input.width : 1
  const safeHeight = input.height > 0 ? input.height : 1
  return {
    x: round4(clamp(input.x / safeWidth, 0, 1)),
    y: round4(clamp(input.y / safeHeight, 0, 1)),
  }
}

/** Canvas.view already maps the rendered box into scene units. Keep that scale so a stroke lands under the pointer. */
export const inkPointFromScenePointer = (point: { readonly x: number; readonly y: number }): InkPointValue =>
  normalizeInkPoint({
    x: point.x,
    y: point.y,
    width: INK_SCENE_WIDTH,
    height: INK_SCENE_HEIGHT,
  })

export const inkCanvasLayoutStyle = {
  display: 'block',
  width: '100%',
  height: 'auto',
  aspectRatio: INK_SCENE_ASPECT_RATIO,
}

export const denormalizeInkPoint = (input: {
  readonly point: InkPointValue
  readonly width: number
  readonly height: number
}): InkPointValue => {
  const isNormalized = input.point.x >= 0 && input.point.x <= 1 && input.point.y >= 0 && input.point.y <= 1
  if (isNormalized) {
    return {
      x: round4(input.point.x * input.width),
      y: round4(input.point.y * input.height),
    }
  }
  return {
    x: round4(clamp(input.point.x, 0, input.width)),
    y: round4(clamp(input.point.y, 0, input.height)),
  }
}

export const appendInkPoint = (input: {
  readonly stroke: ReadonlyArray<InkPointValue>
  readonly point: InkPointValue
  readonly minDistance?: number
}): ReadonlyArray<InkPointValue> => {
  const minDistance = input.minDistance ?? 0.0025
  if (Arr.length(input.stroke) >= MAX_INK_POINTS_PER_STROKE) {
    return input.stroke
  }
  const previous = Arr.last(input.stroke)
  if (Option.isSome(previous)) {
    const dx = input.point.x - previous.value.x
    const dy = input.point.y - previous.value.y
    if (dx * dx + dy * dy < minDistance * minDistance) {
      return input.stroke
    }
  }
  return Arr.append(input.stroke, input.point)
}

type InkDrawing = Pick<DayNoteWrite, 'strokes' | 'strokeColors'>
type AlignedInkDrawing = Required<InkDrawing>
type InkColorValue = AlignedInkDrawing['strokeColors'][number]

const alignInkColors = ({ strokes, strokeColors }: InkDrawing): AlignedInkDrawing => ({
  strokes,
  strokeColors: Arr.map(strokes, (_, index) => strokeColors?.[index] ?? null),
})

export const commitInkStroke = (
  input: InkDrawing & {
    readonly activeStroke: ReadonlyArray<InkPointValue>
    readonly activeColor: InkColorValue
  }
): AlignedInkDrawing => {
  const { strokes, strokeColors } = alignInkColors(input)
  if (!Arr.isReadonlyArrayNonEmpty(input.activeStroke)) {
    return { strokes, strokeColors }
  }
  const limitedStroke: InkStrokeValue = [
    input.activeStroke[0],
    ...Arr.take(Arr.drop(input.activeStroke, 1), MAX_INK_POINTS_PER_STROKE - 1),
  ]
  const overflow = Math.max(0, Arr.length(strokes) + 1 - MAX_INK_STROKES)
  return {
    strokes: Arr.drop(Arr.append(strokes, limitedStroke), overflow),
    strokeColors: Arr.drop(Arr.append(strokeColors, input.activeColor), overflow),
  }
}

export const undoInkStroke = (ink: InkDrawing): AlignedInkDrawing =>
  alignInkColors({ ...ink, strokes: Arr.dropRight(ink.strokes, 1) })

export const toDayNoteWrite = (input: DayNoteWrite): DayNoteWrite & AlignedInkDrawing => {
  const boundedText =
    Str.length(input.text) > MAX_NOTE_TEXT_LENGTH ? Str.slice(0, MAX_NOTE_TEXT_LENGTH)(input.text) : input.text
  return { text: boundedText, ...alignInkColors({ ...input, strokes: Arr.take(input.strokes, MAX_INK_STROKES) }) }
}

export const shouldAcceptPointer = (input: {
  readonly penOnly: boolean
  readonly pointerType: 'mouse' | 'touch' | 'pen' | ''
}): boolean => {
  if (!input.penOnly) {
    return true
  }
  return input.pointerType === 'pen'
}

export interface InkRenderOptions {
  readonly width: number
  readonly height: number
  readonly background: string
  readonly guideColor: string
  readonly inkColor: string
  readonly strokeWidth: number
  readonly showGuides: boolean
  readonly forceMonochrome?: boolean
}

const strokeToShape = (
  stroke: ReadonlyArray<InkPointValue>,
  width: number,
  height: number,
  inkColor: string,
  strokeWidth: number
): Option.Option<Canvas.Shape> => {
  if (!Arr.isReadonlyArrayNonEmpty(stroke)) {
    return Option.none()
  }
  const points = Arr.map(stroke, (point) => denormalizeInkPoint({ point, width, height }))
  if (Arr.length(points) === 1) {
    const first = points[0]
    return Option.some(
      Canvas.Circle({
        x: first.x,
        y: first.y,
        radius: Math.max(1.5, strokeWidth / 2),
        fill: inkColor,
      })
    )
  }
  const first = points[0]
  const rest = Arr.drop(points, 1)
  const commands: ReadonlyArray<Canvas.PathCommand> = [
    Canvas.PathCommand.MoveTo({ x: first.x, y: first.y }),
    ...Arr.map(rest, (pt) => Canvas.PathCommand.LineTo({ x: pt.x, y: pt.y })),
  ]
  return Option.some(
    Canvas.Path({
      commands,
      stroke: inkColor,
      lineWidth: strokeWidth,
      lineCap: 'round',
      lineJoin: 'round',
    })
  )
}

export const strokesToCanvasShapes = (
  input: InkDrawing & {
    readonly activeStroke: ReadonlyArray<InkPointValue>
    readonly activeColor?: InkColorValue
    readonly options: InkRenderOptions
  }
): ReadonlyArray<Canvas.Shape> => {
  const options = input.options
  const backdrop: Canvas.Shape = Canvas.Rect({
    x: 0,
    y: 0,
    width: options.width,
    height: options.height,
    fill: options.background,
  })

  const guideSpacing = 40
  const guideCount = Math.floor((options.height - guideSpacing) / guideSpacing)
  const guides: ReadonlyArray<Canvas.Shape> =
    options.showGuides && guideCount > 0
      ? Arr.makeBy(guideCount, (index) => {
          const y = (index + 1) * guideSpacing
          return Canvas.Path({
            commands: [
              Canvas.PathCommand.MoveTo({ x: 16, y }),
              Canvas.PathCommand.LineTo({ x: options.width - 16, y }),
            ],
            stroke: options.guideColor,
            lineWidth: 1,
          })
        })
      : []

  const allStrokes: ReadonlyArray<ReadonlyArray<InkPointValue>> =
    Arr.length(input.activeStroke) > 0 ? Arr.append(input.strokes, input.activeStroke) : input.strokes

  const strokeShapes = Arr.getSomes(
    Arr.map(allStrokes, (stroke, index) => {
      const color = index < Arr.length(input.strokes) ? input.strokeColors?.[index] : input.activeColor
      return strokeToShape(
        stroke,
        options.width,
        options.height,
        options.forceMonochrome === true ? options.inkColor : (color ?? options.inkColor),
        options.strokeWidth
      )
    })
  )

  return [backdrop, ...guides, ...strokeShapes]
}
