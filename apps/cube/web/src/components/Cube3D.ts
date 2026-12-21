import type { Html } from '@effect/ui/html'
import { describeMove, moveDirection, moveFace } from '@garage/cube'
import type { CubeState, Face, Move, PaintColor } from '@garage/cube'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'

interface FaceSpec {
  readonly face: Face
  readonly offset: number
}

const FACES: ReadonlyArray<FaceSpec> = [
  { face: 'U', offset: 0 },
  { face: 'R', offset: 4 },
  { face: 'F', offset: 8 },
  { face: 'D', offset: 12 },
  { face: 'L', offset: 16 },
  { face: 'B', offset: 20 },
]

interface CubieSpec {
  readonly id: string
  readonly x: -1 | 1
  readonly y: -1 | 1
  readonly z: -1 | 1
  readonly stickers: Partial<Readonly<Record<Face, number>>>
}

const CUBIES: ReadonlyArray<CubieSpec> = [
  { id: 'UBL', x: -1, y: -1, z: -1, stickers: { U: 0, L: 16, B: 21 } },
  { id: 'UBR', x: 1, y: -1, z: -1, stickers: { U: 1, R: 5, B: 20 } },
  { id: 'UFL', x: -1, y: -1, z: 1, stickers: { U: 2, F: 8, L: 17 } },
  { id: 'UFR', x: 1, y: -1, z: 1, stickers: { U: 3, R: 4, F: 9 } },
  { id: 'DFL', x: -1, y: 1, z: 1, stickers: { D: 12, F: 10, L: 19 } },
  { id: 'DFR', x: 1, y: 1, z: 1, stickers: { D: 13, R: 6, F: 11 } },
  { id: 'DBL', x: -1, y: 1, z: -1, stickers: { D: 14, L: 18, B: 23 } },
  { id: 'DBR', x: 1, y: 1, z: -1, stickers: { D: 15, R: 7, B: 22 } },
]

const ALL_SIX_FACES: ReadonlyArray<Face> = ['U', 'D', 'F', 'B', 'R', 'L']

const isCubieOnFace = (cubie: CubieSpec, face: Face): boolean =>
  Match.value(face).pipe(
    Match.when('U', () => cubie.y === -1),
    Match.when('D', () => cubie.y === 1),
    Match.when('R', () => cubie.x === 1),
    Match.when('L', () => cubie.x === -1),
    Match.when('F', () => cubie.z === 1),
    Match.when('B', () => cubie.z === -1),
    Match.exhaustive
  )

const moveTurnTransform = (move: Move): string => {
  const face = moveFace(move)
  const dir = moveDirection(move)
  const mult = Match.value(dir).pipe(
    Match.when('cw', () => 1),
    Match.when('ccw', () => -1),
    Match.when('double', () => 2),
    Match.exhaustive
  )
  return Match.value(face).pipe(
    Match.when('R', () => `rotateX(${90 * mult}deg)`),
    Match.when('L', () => `rotateX(${-90 * mult}deg)`),
    Match.when('U', () => `rotateY(${-90 * mult}deg)`),
    Match.when('D', () => `rotateY(${90 * mult}deg)`),
    Match.when('F', () => `rotateZ(${90 * mult}deg)`),
    Match.when('B', () => `rotateZ(${-90 * mult}deg)`),
    Match.exhaustive
  )
}

const directionGlyph = (direction: 'cw' | 'ccw' | 'double'): string =>
  Match.value(direction).pipe(
    Match.when('cw', () => '↻'),
    Match.when('ccw', () => '↺'),
    Match.when('double', () => '180°'),
    Match.exhaustive
  )

const paintAt = (stickers: ReadonlyArray<PaintColor>, index: number): PaintColor => stickers[index] ?? '_'

export interface TurnAnimation {
  readonly move: Move
  readonly beforeCube: CubeState
  readonly seq: number
}

const renderCubie = <Msg>({
  h,
  cubie,
  stickers,
  highlightFace,
  highlightStickers,
  selectedSticker,
  onSelectSticker,
}: {
  readonly h: Html.H<Msg>
  readonly cubie: CubieSpec
  readonly stickers: ReadonlyArray<PaintColor>
  readonly highlightFace: Option.Option<Face>
  readonly highlightStickers: ReadonlyArray<number>
  readonly selectedSticker: Option.Option<number>
  readonly onSelectSticker: Option.Option<(index: number) => Msg>
}) =>
  h.div
    .class('cubie')
    .style({
      transform: `translate3d(calc(${cubie.x} * var(--cubie-offset)), calc(${cubie.y} * var(--cubie-offset)), calc(${cubie.z} * var(--cubie-offset)))`,
    })
    .children(
      ...Arr.map(ALL_SIX_FACES, (face) => {
        const stickerIdx = cubie.stickers[face]
        const isHighlighted = Option.isSome(highlightFace) && highlightFace.value === face
        if (stickerIdx === undefined) {
          return h.div.class(`cubie-face cubie-face--${face} cubie-face--inner`)
        }
        const color = paintAt(stickers, stickerIdx)
        const isTarget = Option.isSome(selectedSticker) && selectedSticker.value === stickerIdx
        const isCue = !isTarget && Arr.contains(highlightStickers, stickerIdx)
        const stickerEl = h.div
          .class(
            isTarget
              ? `sticker sticker--${color} sticker--target`
              : isCue
                ? `sticker sticker--${color} sticker--cue`
                : Option.isSome(onSelectSticker)
                  ? `sticker sticker--${color} sticker--clickable`
                  : `sticker sticker--${color}`
          )
          .attr('data-sticker', `${face}${stickerIdx}:${color}`)

        const interactiveSticker = Option.match(onSelectSticker, {
          onNone: () => stickerEl,
          onSome: (select) => stickerEl.on('click', () => select(stickerIdx)),
        })

        return h.div
          .class(isHighlighted ? `cubie-face cubie-face--${face} cubie-face--active` : `cubie-face cubie-face--${face}`)
          .children(interactiveSticker)
      })
    )

export const renderCube3D = <Msg>({
  h,
  cube,
  rotX,
  rotY,
  dragging,
  activeMove,
  turnAnim,
  showNet,
  highlightStickers,
  selectedSticker,
  onSelectSticker,
  onDragStart,
  onResetCamera,
}: {
  readonly h: Html.H<Msg>
  readonly cube: ReadonlyArray<PaintColor>
  readonly rotX: number
  readonly rotY: number
  readonly dragging: boolean
  readonly activeMove: Option.Option<Move>
  readonly turnAnim: Option.Option<TurnAnimation>
  readonly showNet: boolean
  readonly highlightStickers: ReadonlyArray<number>
  readonly selectedSticker: Option.Option<number>
  readonly onSelectSticker: Option.Option<(index: number) => Msg>
  readonly onDragStart: (coords: { readonly x: number; readonly y: number }) => Msg
  readonly onResetCamera: () => Msg
}) => {
  const displayStickers: ReadonlyArray<PaintColor> = Option.match(turnAnim, {
    onNone: () => cube,
    onSome: (anim) => anim.beforeCube,
  })
  const bannerMove = Option.match(turnAnim, {
    onNone: () => activeMove,
    onSome: (anim) => Option.some(anim.move),
  })
  const moveInfo = Option.map(bannerMove, describeMove)
  const highlightFace = Option.map(moveInfo, (info) => info.face)

  const turningFace = Option.map(turnAnim, (anim) => moveFace(anim.move))
  const staticCubies = Option.match(turningFace, {
    onNone: () => CUBIES,
    onSome: (face) => Arr.filter(CUBIES, (cubie) => !isCubieOnFace(cubie, face)),
  })
  const turningCubies = Option.match(turningFace, {
    onNone: () => Arr.empty<CubieSpec>(),
    onSome: (face) => Arr.filter(CUBIES, (cubie) => isCubieOnFace(cubie, face)),
  })

  return h.div.class('cube-visual-wrap').children(
    h.div
      .class(dragging ? 'cube-stage cube-stage--dragging' : 'cube-stage')
      .attr('aria-label', '3D 2x2 Cube — drag to rotate')
      .on('pointerdown', ({ x, y }) => onDragStart({ x, y }))
      .on('dblclick', () => onResetCamera())
      .children(
        h.div.class('move-banner').children(
          h.span.class('move-chip').children('Yellow Up · White Down'),
          Option.isSome(selectedSticker)
            ? h.span.class('move-chip move-chip--accent').children('Painting mode · tap a sticker or type W Y G O B R')
            : Option.match(moveInfo, {
                onNone: () => h.span.class('move-chip').children('Drag to rotate'),
                onSome: (info) => h.span.class('move-chip move-chip--accent').children(`${info.move} · ${info.label}`),
              })
        ),
        h.div
          .class(dragging ? 'cube-scene cube-scene--dragging' : 'cube-scene')
          .style({ transform: `rotateX(${rotX}deg) rotateY(${rotY}deg)` })
          .children(
            ...Arr.map(staticCubies, (cubie) =>
              renderCubie({
                h,
                cubie,
                stickers: displayStickers,
                highlightFace,
                highlightStickers,
                selectedSticker,
                onSelectSticker,
              })
            ),
            Option.match(turnAnim, {
              onNone: () => undefined,
              onSome: (anim) =>
                h.div
                  .key(`turn-${anim.seq}`)
                  .class('cube-slice-pivot')
                  .style({ '--turn-to': moveTurnTransform(anim.move) })
                  .children(
                    ...Arr.map(turningCubies, (cubie) =>
                      renderCubie({
                        h,
                        cubie,
                        stickers: displayStickers,
                        highlightFace,
                        highlightStickers: [],
                        selectedSticker: Option.none(),
                        onSelectSticker: Option.none(),
                      })
                    )
                  ),
            }),
            Option.isNone(selectedSticker)
              ? Option.match(moveInfo, {
                  onNone: () => undefined,
                  onSome: (info) =>
                    h.div
                      .class(`cube-overlay-face cube-overlay-face--${info.face}`)
                      .children(
                        h.span.class('face-arrow-badge').children(`${info.move} ${directionGlyph(info.direction)}`)
                      ),
                })
              : undefined
          )
      ),
    showNet || Option.isSome(selectedSticker)
      ? h.div
          .class('net-grid')
          .attr('aria-label', '2D Cube Net')
          .children(
            ...Arr.map(FACES, ({ face, offset }) =>
              h.div.class(`net-face net-face--${face}`).children(
                ...Arr.makeBy(4, (i) => {
                  const idx = offset + i
                  const color = paintAt(cube, idx)
                  const isTarget = Option.isSome(selectedSticker) && selectedSticker.value === idx
                  const isCue = !isTarget && Arr.contains(highlightStickers, idx)
                  const el = h.div.class(
                    isTarget
                      ? `net-sticker sticker--${color} sticker--target`
                      : isCue
                        ? `net-sticker sticker--${color} sticker--cue`
                        : `net-sticker sticker--${color}`
                  )
                  return Option.match(onSelectSticker, {
                    onNone: () => el,
                    onSome: (select) => el.style({ cursor: 'pointer' }).on('click', () => select(idx)),
                  })
                })
              )
            )
          )
      : undefined
  )
}
