import type { Html } from '@effect/ui/html'
import { cubeSize, describeMove, moveDirection, moveFace, parseMoveToken, stickerIndex } from '@garage/cube'
import type { CubeState, Face, Move, PaintColor, ParsedMove } from '@garage/cube'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'

const FACE_ORDER: ReadonlyArray<Face> = ['U', 'R', 'F', 'D', 'L', 'B']
const ALL_SIX_FACES: ReadonlyArray<Face> = ['U', 'D', 'F', 'B', 'R', 'L']

interface CubieSpec {
  readonly id: string
  readonly xi: number
  readonly yi: number
  readonly zi: number
  readonly gx: number
  readonly gy: number
  readonly gz: number
  readonly stickers: Partial<Readonly<Record<Face, number>>>
}

const buildCubies = (n: number): ReadonlyArray<CubieSpec> => {
  const half = (n - 1) / 2
  const out: Array<CubieSpec> = []
  for (let xi = 0; xi < n; xi++) {
    for (let yi = 0; yi < n; yi++) {
      for (let zi = 0; zi < n; zi++) {
        const isInterior = xi > 0 && xi < n - 1 && yi > 0 && yi < n - 1 && zi > 0 && zi < n - 1
        if (isInterior) {
          continue
        }
        const stickers: Partial<Record<Face, number>> = {}
        if (yi === 0) {
          stickers.U = stickerIndex({ size: n, face: 'U', row: zi, col: xi })
        }
        if (xi === n - 1) {
          stickers.R = stickerIndex({ size: n, face: 'R', row: yi, col: n - 1 - zi })
        }
        if (zi === n - 1) {
          stickers.F = stickerIndex({ size: n, face: 'F', row: yi, col: xi })
        }
        if (yi === n - 1) {
          stickers.D = stickerIndex({ size: n, face: 'D', row: n - 1 - zi, col: xi })
        }
        if (xi === 0) {
          stickers.L = stickerIndex({ size: n, face: 'L', row: yi, col: zi })
        }
        if (zi === 0) {
          stickers.B = stickerIndex({ size: n, face: 'B', row: yi, col: n - 1 - xi })
        }
        out.push({
          id: `${xi}-${yi}-${zi}`,
          xi,
          yi,
          zi,
          gx: xi - half,
          gy: yi - half,
          gz: zi - half,
          stickers,
        })
      }
    }
  }
  return out
}

const isCubieInMove = (cubie: CubieSpec, n: number, parsed: ParsedMove): boolean => {
  const depth = Match.value(parsed.face).pipe(
    Match.when('U', () => cubie.yi),
    Match.when('D', () => n - 1 - cubie.yi),
    Match.when('L', () => cubie.xi),
    Match.when('R', () => n - 1 - cubie.xi),
    Match.when('B', () => cubie.zi),
    Match.when('F', () => n - 1 - cubie.zi),
    Match.exhaustive
  )
  return depth >= parsed.layerStart && depth <= parsed.layerEnd
}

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
  innerTurn,
  highlightStickers,
  selectedSticker,
  onSelectSticker,
}: {
  readonly h: Html.H<Msg>
  readonly cubie: CubieSpec
  readonly stickers: ReadonlyArray<PaintColor>
  readonly innerTurn: boolean
  readonly highlightFace: Option.Option<Face>
  readonly highlightStickers: ReadonlyArray<number>
  readonly selectedSticker: Option.Option<number>
  readonly onSelectSticker: Option.Option<(index: number) => Msg>
}) =>
  h.div
    .class('cubie')
    .style({
      transform: `translate3d(calc(${cubie.gx} * var(--cubie-step)), calc(${cubie.gy} * var(--cubie-step)), calc(${cubie.gz} * var(--cubie-step)))`,
    })
    .children(
      ...Arr.map(ALL_SIX_FACES, (face) => {
        const stickerIdx = cubie.stickers[face]
        const isHighlighted = innerTurn || (Option.isSome(highlightFace) && highlightFace.value === face)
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
                ? `sticker sticker--${color} sticker--cue${highlightStickers[0] === stickerIdx ? ' sticker--tracked' : ''}`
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
  const n = Math.max(2, cubeSize(cube))
  const cubies = buildCubies(n)
  const faceCells = n * n

  const displayStickers: ReadonlyArray<PaintColor> = Option.match(turnAnim, {
    onNone: () => cube,
    onSome: (anim) => anim.beforeCube,
  })
  const bannerMove = Option.match(turnAnim, {
    onNone: () => activeMove,
    onSome: (anim) => Option.some(anim.move),
  })
  const moveInfo = Option.map(bannerMove, describeMove)
  const highlighted = Option.flatMap(bannerMove, parseMoveToken)
  const highlightFace = Option.map(
    Option.filter(highlighted, (m) => m.layerStart === 0),
    (m) => m.face
  )

  const turningParsed = Option.flatMap(turnAnim, (anim) => parseMoveToken(anim.move))
  const staticCubies = Option.match(turningParsed, {
    onNone: () => cubies,
    onSome: (parsed) => Arr.filter(cubies, (cubie) => !isCubieInMove(cubie, n, parsed)),
  })
  const turningCubies = Option.match(turningParsed, {
    onNone: () => Arr.empty<CubieSpec>(),
    onSome: (parsed) => Arr.filter(cubies, (cubie) => isCubieInMove(cubie, n, parsed)),
  })

  return h.div.class('cube-visual-wrap').children(
    h.div
      .class(dragging ? 'cube-stage cube-stage--dragging' : 'cube-stage')
      .attr('aria-label', `3D ${n}x${n} Cube — drag to rotate`)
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
          .style({ '--cube-n': String(n), transform: `rotateX(${rotX}deg) rotateY(${rotY}deg)` })
          .children(
            ...Arr.map(staticCubies, (cubie) =>
              renderCubie({
                h,
                cubie,
                stickers: displayStickers,
                highlightFace,
                innerTurn:
                  Option.isSome(highlighted) &&
                  highlighted.value.layerStart > 0 &&
                  isCubieInMove(cubie, n, highlighted.value),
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
                        innerTurn: Option.isSome(highlighted) && highlighted.value.layerStart > 0,
                        highlightStickers: [],
                        selectedSticker: Option.none(),
                        onSelectSticker: Option.none(),
                      })
                    )
                  ),
            }),
            Option.isNone(selectedSticker) && Option.isSome(highlightFace)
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
          .style({ '--cube-n': String(n) })
          .attr('aria-label', '2D Cube Net')
          .children(
            ...Arr.map(FACE_ORDER, (face, faceIdx) => {
              const offset = faceIdx * faceCells
              return h.div.class(`net-face net-face--${face}`).children(
                ...Arr.makeBy(faceCells, (i) => {
                  const idx = offset + i
                  const color = paintAt(cube, idx)
                  const isTarget = Option.isSome(selectedSticker) && selectedSticker.value === idx
                  const isCue = !isTarget && Arr.contains(highlightStickers, idx)
                  const el = h.div.class(
                    isTarget
                      ? `net-sticker sticker--${color} sticker--target`
                      : isCue
                        ? `net-sticker sticker--${color} sticker--cue${highlightStickers[0] === idx ? ' sticker--tracked' : ''}`
                        : `net-sticker sticker--${color}`
                  )
                  return Option.match(onSelectSticker, {
                    onNone: () => el,
                    onSome: (select) => el.style({ cursor: 'pointer' }).on('click', () => select(idx)),
                  })
                })
              )
            })
          )
      : undefined
  )
}
