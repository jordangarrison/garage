import { Canvas, Html } from '@effect/ui/html'
import { DayNote } from '@garage/calendar'
import { EffectiveTheme } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { GetDayNote } from '../api.js'
import { INK_SCENE_HEIGHT, INK_SCENE_WIDTH, inkCanvasLayoutStyle, strokesToCanvasShapes } from '../ink.js'
import { inkPalette } from '../theme.js'

export const renderInkNoteCanvas = <Msg>(input: {
  readonly h: Html.Tags<Msg>
  readonly note: DayNote
  readonly effectiveTheme: EffectiveTheme
  readonly highContrast?: boolean
  readonly size: 'month' | 'day' | 'compact' | 'full'
}) => {
  const { h, note, size } = input
  const highContrast = input.highContrast ?? false
  const palette = inkPalette({ theme: input.effectiveTheme, eink: highContrast })
  const small = size === 'month' || size === 'day'
  const pixelRatio = Match.value(size).pipe(
    Match.when('day', () => 2),
    Match.when('month', () => 1),
    Match.orElse(() => 'auto' as const)
  )
  return Canvas.view(h, {
    width: INK_SCENE_WIDTH,
    height: INK_SCENE_HEIGHT,
    // The day card scales this scene down to a short strip. A 2× bitmap keeps the pen colors sharp.
    pixelRatio,
    shapes: strokesToCanvasShapes({
      ...note,
      activeStroke: [],
      options: {
        width: INK_SCENE_WIDTH,
        height: INK_SCENE_HEIGHT,
        ...palette,
        forceMonochrome: highContrast,
        showGuides: !small && palette.showGuides,
        strokeWidth: small ? 6 : palette.strokeWidth,
      },
    }),
  })
    .class(
      'ink-scene',
      size === 'compact' && 'max-h-full object-contain',
      size === 'day' && 'max-h-16 w-full object-contain xl:max-h-24'
    )
    .style(
      size === 'compact' ? { ...inkCanvasLayoutStyle, maxHeight: '100%', objectFit: 'contain' } : inkCanvasLayoutStyle
    )
    .attr('aria-label', `Handwritten note for ${note.dateIso}`)
    .children('Handwritten day note')
}

// @effect/ui component callable returned by Html.component().make() has a fixed two-argument signature.
// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const InkPreview = Html.component({
  name: 'InkPreview',
  props: Schema.Struct({
    dateIso: Schema.String,
    highContrast: Schema.Boolean,
    effectiveTheme: EffectiveTheme,
    compact: Schema.Boolean,
    note: Schema.optionalKey(DayNote),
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
    // The board already loaded this day's note. Show it while GetDayNote is still catching up.
    const note = Match.valueTags(h.queries.note, {
      Initial: () => h.props.note,
      Failure: () => h.props.note,
      Success: ({ value }) => Option.getOrUndefined(value),
    })

    if (note === undefined) {
      return h.div
        .class(
          'eink-card flex items-center justify-center rounded-xl border border-dashed border-rule bg-canvas p-3 text-center text-muted',
          compact ? 'h-full min-h-16 text-sm' : 'min-h-[160px] text-lg'
        )
        .children('No ink note for this day.')
    }

    const hasStrokes = Arr.length(note.strokes) > 0
    const hasText = Str.isNonEmpty(Str.trim(note.text))
    return h.div.class('flex flex-col gap-3', compact && 'h-full min-h-0').children(
      hasStrokes &&
        h.div
          .class('eink-card overflow-hidden rounded-xl border border-rule bg-ink-paper', compact && 'min-h-0 flex-1')
          .children(
            renderInkNoteCanvas({
              h,
              note,
              highContrast,
              effectiveTheme: h.props.effectiveTheme,
              size: compact ? 'compact' : 'full',
            })
          ),
      hasText &&
        h.p
          .class(
            'whitespace-pre-wrap break-words text-ink',
            compact ? 'line-clamp-2 shrink-0 text-sm' : 'text-lg leading-relaxed'
          )
          .children(note.text),
      !hasStrokes && !hasText && h.p.class('text-lg text-muted').children('No ink note for this day.')
    )
  },
})
