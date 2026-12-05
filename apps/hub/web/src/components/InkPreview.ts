import { Canvas, Html } from '@effect/ui/html'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetDayNote } from '../api.js'
import { INK_SCENE_HEIGHT, INK_SCENE_WIDTH, inkCanvasLayoutStyle, strokesToCanvasShapes } from '../ink.js'
import { EffectiveTheme, inkPalette } from '../theme.js'

// @effect/ui component callable returned by Html.component().make() has a fixed two-argument signature.
// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const InkPreview = Html.component({
  name: 'InkPreview',
  props: Schema.Struct({
    dateIso: Schema.String,
    highContrast: Schema.Boolean,
    effectiveTheme: EffectiveTheme,
    compact: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    note: {
      query: GetDayNote,
      args: ({ props }) => ({ dateIso: props.dateIso }),
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { highContrast, compact } = h.props
    const noteOption = Match.valueTags(h.queries.note, {
      Initial: () => Option.none(),
      Failure: () => Option.none(),
      Success: ({ value }) => value,
    })

    return Option.match(noteOption, {
      onNone: () =>
        h.div
          .class(
            'eink-card flex items-center justify-center rounded-xl border border-dashed border-rule bg-canvas p-3 text-center text-muted',
            compact ? 'min-h-16 text-sm' : 'min-h-[160px] text-lg'
          )
          .children('No ink note pinned for today.'),
      onSome: (note) => {
        const hasStrokes = Arr.length(note.strokes) > 0
        const hasText = Str.isNonEmpty(Str.trim(note.text))
        const shapes = strokesToCanvasShapes({
          strokes: note.strokes,
          activeStroke: [],
          options: {
            width: INK_SCENE_WIDTH,
            height: INK_SCENE_HEIGHT,
            ...inkPalette({ theme: h.props.effectiveTheme, eink: highContrast }),
          },
        })

        return h.div.class('flex flex-col gap-3').children(
          hasStrokes &&
            h.div.class('eink-card overflow-hidden rounded-xl border border-rule bg-ink-paper').children(
              Canvas.view(h, {
                width: INK_SCENE_WIDTH,
                height: INK_SCENE_HEIGHT,
                pixelRatio: 'auto',
                shapes,
              })
                .class('ink-scene', compact && 'max-h-36 object-contain xl:max-h-48')
                .style(inkCanvasLayoutStyle)
                .attr('aria-label', `Pinned ink note for ${h.props.dateIso}`)
                .children('Handwritten day note')
            ),
          hasText &&
            h.p
              .class(
                'whitespace-pre-wrap break-words text-ink',
                compact ? 'line-clamp-2 text-sm' : 'text-lg leading-relaxed'
              )
              .children(note.text),
          !hasStrokes && !hasText && h.p.class('text-lg text-muted').children('No ink note pinned for today.')
        )
      },
    })
  },
})
