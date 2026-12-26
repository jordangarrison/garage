import type { Html } from '@effect/ui/html'
import { COLOR_NAMES, cubeSize, describeMove, movePurpose, stickerLocation } from '@garage/cube'
import type { CubeState, Move, traceSequence } from '@garage/cube'
import * as Arr from 'effect/Array'

export const renderGuide = <Msg>({
  h,
  trace,
  cube,
  remaining,
  setup,
  predict,
  guess,
  onGuess,
  onToggle,
  recall,
}: {
  readonly h: Html.H<Msg>
  readonly trace: ReturnType<typeof traceSequence>
  readonly cube: CubeState
  readonly remaining: ReadonlyArray<Move>
  readonly setup: boolean
  readonly predict: boolean
  readonly guess: number
  readonly onGuess: (face: number) => Msg
  readonly onToggle: () => Msg
  readonly recall: boolean
}) => {
  const size = cubeSize(cube)
  const location = (index: number) => stickerLocation({ size, index })
  const destination = location(trace.destination)
  const current = location(trace.current)
  const next = location(trace.next)
  const move = remaining[0]
  const asking = predict && guess === -1 && move !== undefined
  const color = COLOR_NAMES[trace.color]
  const diagram = (state: CubeState, index: number, label: string) => {
    const pos = location(index)
    return h.div.class('trace-side').children(
      h.strong.children(`${label} · ${pos.name}`),
      h.div
        .class('trace-face')
        .attr('role', 'img')
        .attr('aria-label', `${color} at ${pos.label}`)
        .style({ '--face-size': String(size) })
        .children(
          ...Arr.makeBy(size * size, (i) => {
            const at = pos.face * size * size + i
            return h.span
              .class(`sticker--${state[at]}${at === index ? ' trace-mark' : ''}`)
              .children(at === index ? '●' : '')
          })
        ),
      h.span.class('muted').children(`Row ${pos.row} · Col ${pos.column}`)
    )
  }
  return h.div.class('sequence-guide').children(
    h.div.class('row').children(
      h.strong.children(`Follow the ${color} sticker`),
      h.button
        .class('btn')
        .attr('type', 'button')
        .on('click', onToggle)
        .children(predict ? 'Show comparison' : 'Predict first')
    ),
    h.div.class('trace-pair').children(
      diagram(trace.before, trace.source, 'Start'),
      h.span.class('trace-arrow').children('→'),
      asking
        ? h.div.class('trace-side').children(
            h.strong.children('Which face will it reach?'),
            h.div.class('guess-grid').children(
              ...Arr.makeBy(6, (i) => {
                const name = location(i * size * size).name
                return h.button
                  .class('btn')
                  .attr('type', 'button')
                  .attr('aria-label', `Predict ${name}`)
                  .on('click', () => onGuess(i))
                  .children(name)
              })
            )
          )
        : diagram(trace.after, trace.destination, 'Finish')
    ),
    predict && guess >= 0
      ? h.strong
          .attr('role', 'status')
          .children(
            guess === destination.face
              ? `Correct! It finishes on the ${destination.name} face.`
              : `It finishes on the ${destination.name} face. Follow the dot through the turns.`
          )
      : undefined,
    h.div
      .class('muted')
      .children(
        `Now on ${current.label}. Read each face straight on. For the top, keep the front below it. For the bottom, keep the front above it.`
      ),
    move === undefined
      ? h.strong.children(trace.checkpoint)
      : recall || asking
        ? undefined
        : h.div
            .class('trace-next')
            .children(
              h.strong.children(`${move} · ${describeMove(move).label}`),
              h.div.children(
                trace.current === trace.next
                  ? 'The marked sticker stays put on this turn.'
                  : `The marked sticker moves to ${next.label}.`
              ),
              h.div
                .class('muted')
                .children(remaining.length === 1 && !setup ? trace.checkpoint : movePurpose({ cube, remaining, setup }))
            )
  )
}
