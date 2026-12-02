import { Canvas, Html } from '@effect/ui/html'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetDayNote } from '../api.js'
import { INK_SCENE_HEIGHT, INK_SCENE_WIDTH, inkCanvasLayoutStyle, strokesToCanvasShapes } from '../ink.js'

// @effect/ui component callable returned by Html.component().make() has a fixed two-argument signature.
// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const InkPreview = Html.component({
  name: 'InkPreview',
  props: Schema.Struct({
    dateIso: Schema.String,
    highContrast: Schema.Boolean,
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
    const highContrast = h.props.highContrast
    const noteOption = Match.valueTags(h.queries.note, {
      Initial: () => Option.none(),
      Failure: () => Option.none(),
      Success: ({ value }) => value,
    })

    return Option.match(noteOption, {
      onNone: () =>
        h.div
          .class(
            'eink-card flex min-h-[160px] items-center justify-center rounded-xl border border-dashed p-5 text-center text-lg',
            highContrast ? 'border-[#000000] text-[#000000]' : 'border-[#E7E2D8] bg-[#FAF8F5] text-[#71717A]'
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
            background: highContrast ? '#FFFFFF' : '#FFFDF9',
            guideColor: highContrast ? '#FFFFFF' : '#EDE7DC',
            inkColor: highContrast ? '#000000' : '#18181B',
            strokeWidth: highContrast ? 3.2 : 2.6,
            showGuides: !highContrast,
          },
        })

        return h.div.class('flex flex-col gap-3').children(
          hasStrokes &&
            h.div
              .class(
                'eink-card overflow-hidden rounded-xl border',
                highContrast ? 'border-[#000000] bg-[#FFFFFF]' : 'border-[#E7E2D8] bg-[#FFFDF9]'
              )
              .children(
                Canvas.view(h, {
                  width: INK_SCENE_WIDTH,
                  height: INK_SCENE_HEIGHT,
                  pixelRatio: 'auto',
                  shapes,
                })
                  .class('ink-scene')
                  .style(inkCanvasLayoutStyle)
                  .attr('aria-label', `Pinned ink note for ${h.props.dateIso}`)
                  .children('Handwritten day note')
              ),
          hasText &&
            h.p
              .class('whitespace-pre-wrap text-lg leading-relaxed', highContrast ? 'text-[#000000]' : 'text-[#18181B]')
              .children(note.text),
          !hasStrokes &&
            !hasText &&
            h.p.class('eink-muted text-lg text-[#71717A]').children('No ink note pinned for today.')
        )
      },
    })
  },
})
