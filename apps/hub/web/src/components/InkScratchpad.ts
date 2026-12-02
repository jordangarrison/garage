import { Command, UiSchema } from '@effect/ui'
import type { Component } from '@effect/ui'
import { Canvas, Html } from '@effect/ui/html'
import { DayNote, DayNoteWrite, InkPoint, InkStroke } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { DayNotesTag, GetDayNote, HubApi } from '../api.js'
import { formatDayShort } from '../calendar-math.js'
import {
  INK_SCENE_HEIGHT,
  INK_SCENE_WIDTH,
  appendInkPoint,
  commitInkStroke,
  normalizeInkPoint,
  shouldAcceptPointer,
  strokesToCanvasShapes,
  toDayNoteWrite,
  undoInkStroke,
} from '../ink.js'
import type { InkStrokeValue } from '../ink.js'

const PointerKind = Schema.Literals(['mouse', 'touch', 'pen', ''])

export const InkScratchpadMessage = UiSchema.TaggedEnum({
  PointerDown: { x: Schema.Finite, y: Schema.Finite, pointerType: PointerKind },
  PointerMove: { x: Schema.Finite, y: Schema.Finite, pointerType: PointerKind },
  PointerUp: { x: Schema.Finite, y: Schema.Finite, pointerType: PointerKind },
  ToggledPenOnly: {},
  ClickedUndo: {},
  ClickedClear: {},
  UpdatedText: { text: Schema.String },
  ClickedSave: {},
  SucceededSave: { note: DayNote },
  FailedSave: { message: Schema.String },
})

export class SaveDayNoteCommand extends Command.Service<SaveDayNoteCommand>()('hub/SaveDayNote', {
  args: {
    dateIso: Schema.String,
    note: DayNoteWrite,
  },
  success: InkScratchpadMessage,
  mode: 'queue',
  invalidates: () => [DayNotesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* HubApi
      return ({ dateIso, note }) =>
        api.upsertDayNote(dateIso, note).pipe(
          Effect.match({
            onSuccess: (saved) => InkScratchpadMessage.SucceededSave({ note: saved }),
            onFailure: (error) => InkScratchpadMessage.FailedSave({ message: error.message }),
          })
        )
    })
  )
}

const InkScratchpadModel = Schema.Struct({
  text: Schema.String,
  strokes: Schema.Array(InkStroke),
  activeStroke: Schema.Array(InkPoint),
  activePointer: Schema.Option(PointerKind),
  penOnly: Schema.Boolean,
  dirty: Schema.Boolean,
  statusText: Schema.Option(Schema.String),
  errorText: Schema.Option(Schema.String),
})

type InkScratchpadModelValue = typeof InkScratchpadModel.Type
type NoteQueryResult = Component.QueryResultOf<Component.QueryOne<typeof GetDayNote>>

interface ResolvedDraft {
  readonly text: string
  readonly strokes: ReadonlyArray<InkStrokeValue>
}

const resolveDraft = (model: InkScratchpadModelValue, queryResult: NoteQueryResult): ResolvedDraft => {
  if (model.dirty) {
    return { text: model.text, strokes: model.strokes }
  }
  return Match.valueTags(queryResult, {
    Initial: () => ({ text: model.text, strokes: model.strokes }),
    Failure: () => ({ text: model.text, strokes: model.strokes }),
    Success: ({ value }) =>
      Option.match(value, {
        onNone: () => ({ text: '', strokes: [] }),
        onSome: (note) => ({ text: note.text, strokes: note.strokes }),
      }),
  })
}

// @effect/ui component callable returned by Html.component().make() has a fixed two-argument signature.
// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const InkScratchpad = Html.component({
  name: 'InkScratchpad',
  props: Schema.Struct({
    dateIso: Schema.String,
    heading: Schema.String,
    compact: Schema.Boolean,
  }),
  model: InkScratchpadModel,
  message: InkScratchpadMessage,
  queries: {
    note: {
      query: GetDayNote,
      args: ({ props }) => ({ dateIso: props.dateIso }),
    },
  },
}).make({
  init: () => ({
    text: '',
    strokes: [],
    activeStroke: [],
    activePointer: Option.none(),
    penOnly: false,
    dirty: false,
    statusText: Option.none(),
    errorText: Option.none(),
  }),
  update: ($, message) =>
    InkScratchpadMessage.match(message, {
      PointerDown: ({ pointerType, x, y }) => {
        if (Option.isSome($.model.activePointer) || !shouldAcceptPointer({ penOnly: $.model.penOnly, pointerType })) {
          return $.model
        }
        const current = resolveDraft($.model, $.queries.note)
        const point = normalizeInkPoint({ x, y, width: INK_SCENE_WIDTH, height: INK_SCENE_HEIGHT })
        return $.evolve({
          text: current.text,
          strokes: current.strokes,
          activeStroke: [point],
          activePointer: Option.some(pointerType),
          dirty: true,
          statusText: Option.none(),
          errorText: Option.none(),
        })
      },
      PointerMove: ({ pointerType, x, y }) => {
        if (!Option.contains($.model.activePointer, pointerType)) {
          return $.model
        }
        const point = normalizeInkPoint({ x, y, width: INK_SCENE_WIDTH, height: INK_SCENE_HEIGHT })
        return $.evolve({
          activeStroke: (stroke) => appendInkPoint({ stroke, point }),
        })
      },
      PointerUp: ({ x, y, pointerType }) => {
        if (!Option.contains($.model.activePointer, pointerType)) {
          return $.model
        }
        const point = normalizeInkPoint({ x, y, width: INK_SCENE_WIDTH, height: INK_SCENE_HEIGHT })
        const finished = appendInkPoint({ stroke: $.model.activeStroke, point, minDistance: 0.001 })
        return $.evolve({
          strokes: (strokes) => commitInkStroke({ strokes, activeStroke: finished }),
          activeStroke: [],
          activePointer: Option.none(),
          dirty: true,
        })
      },
      ToggledPenOnly: () => $.evolve({ penOnly: !$.model.penOnly }),
      ClickedUndo: () => {
        const current = resolveDraft($.model, $.queries.note)
        if (Arr.length(current.strokes) === 0) {
          return $.model
        }
        return $.evolve({
          text: current.text,
          strokes: undoInkStroke(current.strokes),
          activeStroke: [],
          activePointer: Option.none(),
          dirty: true,
          statusText: Option.none(),
          errorText: Option.none(),
        })
      },
      ClickedClear: () => {
        const current = resolveDraft($.model, $.queries.note)
        if (Arr.length(current.strokes) === 0) {
          return $.model
        }
        return $.evolve({
          text: current.text,
          strokes: [],
          activeStroke: [],
          activePointer: Option.none(),
          dirty: true,
          statusText: Option.none(),
          errorText: Option.none(),
        })
      },
      UpdatedText: ({ text }) => {
        const current = resolveDraft($.model, $.queries.note)
        return $.evolve({
          text,
          strokes: current.strokes,
          dirty: true,
          statusText: Option.none(),
          errorText: Option.none(),
        })
      },
      ClickedSave: () => {
        const current = resolveDraft($.model, $.queries.note)
        const payload = toDayNoteWrite({ text: current.text, strokes: current.strokes })
        return $.evolve({
          text: payload.text,
          strokes: payload.strokes,
          statusText: Option.none(),
          errorText: Option.none(),
        }).run(SaveDayNoteCommand.make({ dateIso: $.props.dateIso, note: payload }))
      },
      SucceededSave: ({ note }) =>
        $.evolve({
          text: note.text,
          strokes: note.strokes,
          activeStroke: [],
          activePointer: Option.none(),
          dirty: false,
          statusText: Option.some('Saved to hub'),
          errorText: Option.none(),
        }),
      FailedSave: ({ message: errorMessage }) =>
        $.evolve({
          statusText: Option.none(),
          errorText: Option.some(errorMessage),
        }),
    }),
  view: (h, model) => {
    const current = resolveDraft(model, h.queries.note)
    const isSaving = h.isRunning(SaveDayNoteCommand)
    const isLoading = Match.valueTags(h.queries.note, {
      Initial: () => true,
      Success: () => false,
      Failure: () => false,
    })
    const shortDate = formatDayShort(h.props.dateIso)
    const strokeCount = Arr.length(current.strokes)

    const shapes = strokesToCanvasShapes({
      strokes: current.strokes,
      activeStroke: model.activeStroke,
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

    return h.section
      .class('paper-card flex flex-col gap-4 p-4 sm:p-5')
      .attr('aria-label', h.props.heading)
      .children(
        h.div.class('flex flex-wrap items-start justify-between gap-3').children(
          h.div
            .class('flex flex-col')
            .children(
              h.h2.class('text-base font-semibold tracking-tight text-[#18181B]').children(h.props.heading),
              h.p
                .class('font-mono-tabular text-xs text-[#71717A]')
                .children(
                  `${shortDate.weekday} ${shortDate.month} ${shortDate.day} · ${String(strokeCount)} ${strokeCount === 1 ? 'stroke' : 'strokes'}`
                )
            ),
          h.div.class('flex flex-wrap items-center gap-2').children(
            h.button
              .attr('type', 'button')
              .attr('aria-pressed', model.penOnly ? 'true' : 'false')
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border px-3 py-2 text-xs font-medium',
                model.penOnly
                  ? 'border-[#18181B] bg-[#18181B] text-[#FAF8F5]'
                  : 'border-[#E7E2D8] bg-[#FAF8F5] text-[#52525B] hover:border-[#D3CAB9]'
              )
              .on('click', InkScratchpadMessage.ToggledPenOnly())
              .children(model.penOnly ? 'Stylus only' : 'Pen + Touch'),
            h.button
              .attr('type', 'button')
              .disabled(strokeCount === 0)
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F3EFE8] disabled:opacity-40'
              )
              .on('click', InkScratchpadMessage.ClickedUndo())
              .children('Undo'),
            h.button
              .attr('type', 'button')
              .disabled(strokeCount === 0)
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-[#E7E2D8] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#52525B] hover:bg-[#F3EFE8] disabled:opacity-40'
              )
              .on('click', InkScratchpadMessage.ClickedClear())
              .children('Clear Ink')
          )
        ),
        h.div.class('overflow-hidden rounded-xl border border-[#E7E2D8] bg-[#FFFDF9]').children(
          Canvas.view(h, {
            width: INK_SCENE_WIDTH,
            height: INK_SCENE_HEIGHT,
            pixelRatio: 'auto',
            shapes,
            onPointerDown: ({ pointerType, x, y }) => InkScratchpadMessage.PointerDown({ x, y, pointerType }),
            onPointerMove: ({ pointerType, x, y }) => InkScratchpadMessage.PointerMove({ x, y, pointerType }),
            onPointerUp: ({ pointerType, x, y }) => InkScratchpadMessage.PointerUp({ x, y, pointerType }),
          })
            .class('ink-canvas')
            .style({
              width: '100%',
              height: h.props.compact ? '210px' : '270px',
              touchAction: 'none',
            })
            .attr('aria-label', `Ink scratchpad for ${h.props.dateIso}`)
            .children('Stylus and touch ink scratchpad')
        ),
        h.div.class('flex flex-col gap-1.5').children(
          h.label
            .attr('for', `day-note-text-${h.props.dateIso}`)
            .class('text-xs font-medium uppercase tracking-wider text-[#71717A]')
            .children('Typed note'),
          h.textarea
            .id(`day-note-text-${h.props.dateIso}`)
            .attr('rows', h.props.compact ? '2' : '3')
            .attr('placeholder', 'Jot reminders, shopping items, or pickup notes...')
            .class(
              'w-full rounded-xl border border-[#E7E2D8] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#18181B] focus:bg-[#FFFFFF]'
            )
            .value(current.text)
            .on('input', ({ value }) => InkScratchpadMessage.UpdatedText({ text: value }))
        ),
        h.div.class('flex flex-wrap items-center justify-between gap-3').children(
          h.div.class('text-xs text-[#71717A]').children(
            Option.match(model.errorText, {
              onSome: (err) => h.span.class('font-medium text-[#C25E3E]').children(err),
              onNone: () =>
                Option.match(model.statusText, {
                  onSome: (status) => h.span.class('font-medium text-[#4D7C5D]').children(status),
                  onNone: () =>
                    isLoading
                      ? 'Loading note...'
                      : model.dirty
                        ? 'Unsaved changes'
                        : model.penOnly
                          ? 'Palm rejection on — stylus input only'
                          : 'Ready for pen or touch',
                }),
            })
          ),
          h.button
            .attr('type', 'button')
            .disabled(isSaving || !model.dirty)
            .class(
              'touch-target inline-flex items-center justify-center rounded-lg bg-[#18181B] px-5 py-2.5 text-sm font-medium text-[#FAF8F5] hover:bg-[#27272A] disabled:opacity-40'
            )
            .on('click', InkScratchpadMessage.ClickedSave())
            .children(isSaving ? 'Saving...' : 'Save Note')
        )
      )
  },
})
