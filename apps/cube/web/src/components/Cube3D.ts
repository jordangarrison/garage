import type { Html } from '@effect/ui/html'
import { describeMove, stickerAt } from '@garage/cube'
import type { CubeState, Face, Move } from '@garage/cube'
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

const directionGlyph = (direction: 'cw' | 'ccw' | 'double'): string =>
  Match.value(direction).pipe(
    Match.when('cw', () => '↻'),
    Match.when('ccw', () => '↺'),
    Match.when('double', () => '180°'),
    Match.exhaustive
  )

export const renderCube3D = <Msg>({
  h,
  cube,
  rotX,
  rotY,
  dragging,
  activeMove,
  showNet,
  onDragStart,
}: {
  readonly h: Html.H<Msg>
  readonly cube: CubeState
  readonly rotX: number
  readonly rotY: number
  readonly dragging: boolean
  readonly activeMove: Option.Option<Move>
  readonly showNet: boolean
  readonly onDragStart: (coords: { readonly x: number; readonly y: number }) => Msg
}) => {
  const moveInfo = Option.map(activeMove, describeMove)

  return h.div.class('cube-visual-wrap').children(
    h.div
      .class(dragging ? 'cube-stage cube-stage--dragging' : 'cube-stage')
      .attr('aria-label', '3D 2x2 Cube — drag to rotate')
      .on('pointerdown', ({ x, y }) => onDragStart({ x, y }))
      .children(
        h.div.class('move-banner').children(
          h.span.class('move-chip').children('Yellow Up · White Down'),
          Option.match(moveInfo, {
            onNone: () => h.span.class('move-chip').children('Drag to rotate'),
            onSome: (info) => h.span.class('move-chip move-chip--accent').children(`${info.move} · ${info.label}`),
          })
        ),
        h.div
          .class(dragging ? 'cube-scene cube-scene--dragging' : 'cube-scene')
          .style({ transform: `rotateX(${rotX}deg) rotateY(${rotY}deg)` })
          .children(
            ...Arr.map(FACES, ({ face, offset }) => {
              const isTurning = Option.isSome(moveInfo) && moveInfo.value.face === face
              return h.div
                .class(isTurning ? `cube-face cube-face--${face} cube-face--active` : `cube-face cube-face--${face}`)
                .children(
                  ...Arr.makeBy(4, (i) => {
                    const color = stickerAt(cube, offset + i)
                    return h.div.class(`sticker sticker--${color}`).attr('data-sticker', `${face}${i}:${color}`)
                  }),
                  isTurning && Option.isSome(moveInfo)
                    ? h.div
                        .class('face-arrow')
                        .children(
                          h.span
                            .class('face-arrow-badge')
                            .children(`${moveInfo.value.move} ${directionGlyph(moveInfo.value.direction)}`)
                        )
                    : undefined
                )
            })
          )
      ),
    showNet
      ? h.div
          .class('net-grid')
          .attr('aria-label', '2D Cube Net')
          .children(
            ...Arr.map(FACES, ({ face, offset }) =>
              h.div.class(`net-face net-face--${face}`).children(
                ...Arr.makeBy(4, (i) => {
                  const color = stickerAt(cube, offset + i)
                  return h.div.class(`net-sticker sticker--${color}`)
                })
              )
            )
          )
      : undefined
  )
}
