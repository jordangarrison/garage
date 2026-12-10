import { Command, UiSchema } from '@effect/ui'
import type { Component } from '@effect/ui'
import { Canvas, Html } from '@effect/ui/html'
import { DayNote, DayNoteWrite, InkColor, InkPoint, InkStroke } from '@garage/calendar'
import { EffectiveTheme } from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { DayNotesTag, GetDayNote, HubApi } from '../api.js'
import { formatDayShort } from '../calendar-math.js'
import {
  INK_PEN_COLORS,
  INK_SCENE_HEIGHT,
  INK_SCENE_WIDTH,
  appendInkPoint,
  commitInkStroke,
  inkCanvasLayoutStyle,
  inkPointFromScenePointer,
  shouldAcceptPointer,
  strokesToCanvasShapes,
  toDayNoteWrite,
  undoInkStroke,
} from '../ink.js'
import { inkPalette } from '../theme.js'

const PointerKind = Schema.Literals(['mouse', 'touch', 'pen', ''])
const PenColor = Schema.NullOr(InkColor)

export const InkScratchpadMessage = UiSchema.TaggedEnum({
  PointerDown: { x: Schema.Finite, y: Schema.Finite, pointerType: PointerKind },
  PointerMove: { x: Schema.Finite, y: Schema.Finite, pointerType: PointerKind },
  PointerUp: { x: Schema.Finite, y: Schema.Finite, pointerType: PointerKind },
  ToggledPenOnly: {},
  SelectedColor: { color: PenColor },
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
  strokeColors: Schema.Array(PenColor),
  selectedColor: PenColor,
  activeColor: PenColor,
  activeStroke: Schema.Array(InkPoint),
  activePointer: Schema.Option(PointerKind),
  penOnly: Schema.Boolean,
  dirty: Schema.Boolean,
  statusText: Schema.Option(Schema.String),
  errorText: Schema.Option(Schema.String),
})

type InkScratchpadModelValue = typeof InkScratchpadModel.Type
type NoteQueryResult = Component.QueryResultOf<Component.QueryOne<typeof GetDayNote>>

const resolveDraft = (model: InkScratchpadModelValue, queryResult: NoteQueryResult) => {
  if (model.dirty || !Predicate.isTagged(queryResult, 'Success')) {
    return { text: model.text, strokes: model.strokes, strokeColors: model.strokeColors }
  }
  return Option.match(queryResult.value, {
    onNone: () => ({ text: '', strokes: [], strokeColors: [] }),
    onSome: ({ text, strokes, strokeColors = [] }) => ({ text, strokes, strokeColors }),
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
    effectiveTheme: EffectiveTheme,
    highContrast: Schema.optionalKey(Schema.Boolean),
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
    strokeColors: [],
    selectedColor: null,
    activeColor: null,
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
        const point = inkPointFromScenePointer({ x, y })
        return $.evolve({
          ...current,
          activeStroke: [point],
          activeColor: $.model.selectedColor,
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
        const point = inkPointFromScenePointer({ x, y })
        return $.evolve({
          activeStroke: (stroke) => appendInkPoint({ stroke, point }),
        })
      },
      PointerUp: ({ x, y, pointerType }) => {
        if (!Option.contains($.model.activePointer, pointerType)) {
          return $.model
        }
        const point = inkPointFromScenePointer({ x, y })
        const finished = appendInkPoint({ stroke: $.model.activeStroke, point, minDistance: 0.001 })
        return $.evolve({
          ...commitInkStroke({ ...$.model, activeStroke: finished }),
          activeStroke: [],
          activePointer: Option.none(),
          dirty: true,
        })
      },
      ToggledPenOnly: () => $.evolve({ penOnly: !$.model.penOnly }),
      SelectedColor: ({ color }) => $.evolve({ selectedColor: color }),
      ClickedUndo: () => {
        const current = resolveDraft($.model, $.queries.note)
        if (Arr.length(current.strokes) === 0) {
          return $.model
        }
        return $.evolve({
          text: current.text,
          ...undoInkStroke(current),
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
          strokeColors: [],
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
          ...current,
          text,
          dirty: true,
          statusText: Option.none(),
          errorText: Option.none(),
        })
      },
      ClickedSave: () => {
        const current = resolveDraft($.model, $.queries.note)
        const payload = toDayNoteWrite(current)
        return $.evolve({
          ...payload,
          statusText: Option.none(),
          errorText: Option.none(),
        }).run(SaveDayNoteCommand.make({ dateIso: $.props.dateIso, note: payload }))
      },
      SucceededSave: ({ note }) =>
        $.evolve({
          text: note.text,
          strokes: note.strokes,
          strokeColors: note.strokeColors ?? [],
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
    const isLoading = Predicate.isTagged(h.queries.note, 'Initial')
    const canEdit = !isSaving && (model.dirty || Predicate.isTagged(h.queries.note, 'Success'))
    const highContrast = h.props.highContrast === true
    const palette = inkPalette({ theme: h.props.effectiveTheme, eink: highContrast })
    const shortDate = formatDayShort(h.props.dateIso)
    const strokeCount = Arr.length(current.strokes)

    const shapes = strokesToCanvasShapes({
      ...current,
      activeStroke: model.activeStroke,
      activeColor: model.activeColor,
      options: {
        width: INK_SCENE_WIDTH,
        height: INK_SCENE_HEIGHT,
        ...palette,
        forceMonochrome: highContrast,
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
              h.h2.class('text-base font-semibold tracking-tight text-ink').children(h.props.heading),
              h.p
                .class('font-mono-tabular text-xs text-muted')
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
                  ? 'border-action bg-action text-on-action'
                  : 'border-rule bg-canvas text-secondary hover:border-rule-strong'
              )
              .on('click', InkScratchpadMessage.ToggledPenOnly())
              .children(model.penOnly ? 'Stylus only' : 'Pen + Touch'),
            h.button
              .attr('type', 'button')
              .disabled(!canEdit || strokeCount === 0)
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-paper px-3 py-2 text-xs font-medium text-ink hover:bg-surface disabled:opacity-40'
              )
              .on('click', InkScratchpadMessage.ClickedUndo())
              .children('Undo'),
            h.button
              .attr('type', 'button')
              .disabled(!canEdit || strokeCount === 0)
              .class(
                'touch-target inline-flex items-center justify-center rounded-lg border border-rule bg-paper px-3 py-2 text-xs font-medium text-secondary hover:bg-surface disabled:opacity-40'
              )
              .on('click', InkScratchpadMessage.ClickedClear())
              .children('Clear Ink')
          )
        ),
        h.div
          .class('flex flex-wrap items-center gap-x-2')
          .attr('role', 'group')
          .attr('aria-label', 'Pen color')
          .children(
            h.span.class('text-xs font-medium text-secondary').children('Pen color'),
            Arr.map(INK_PEN_COLORS, ({ label, color }) =>
              h.button
                .key(label)
                .attr('type', 'button')
                .attr('aria-label', `Pen color: ${label}`)
                .attr('title', label)
                .attr('aria-pressed', model.selectedColor === color ? 'true' : 'false')
                .class(
                  'touch-target grid place-items-center rounded-full border-2',
                  model.selectedColor === color ? 'border-ink' : 'border-transparent hover:border-rule'
                )
                .on('click', InkScratchpadMessage.SelectedColor({ color }))
                .children(
                  highContrast
                    ? h.span.attr('aria-hidden', 'true').class('px-2 text-xs').children(label)
                    : h.span.class('size-7 rounded-full').style({ backgroundColor: color ?? palette.inkColor })
                )
            )
          ),
        h.div.class('overflow-hidden rounded-xl border border-rule bg-ink-paper').children(
          Canvas.view(h, {
            width: INK_SCENE_WIDTH,
            height: INK_SCENE_HEIGHT,
            pixelRatio: 'auto',
            shapes,
            onPointerDown: canEdit
              ? ({ pointerType, x, y }) => InkScratchpadMessage.PointerDown({ x, y, pointerType })
              : undefined,
            onPointerMove: ({ pointerType, x, y }) => InkScratchpadMessage.PointerMove({ x, y, pointerType }),
            onPointerUp: ({ pointerType, x, y }) => InkScratchpadMessage.PointerUp({ x, y, pointerType }),
          })
            .class('ink-scene ink-canvas touch-target')
            .style({
              ...inkCanvasLayoutStyle,
              touchAction: 'none',
            })
            .attr('aria-label', `Ink scratchpad for ${h.props.dateIso}`)
            .children('Stylus and touch ink scratchpad')
        ),
        h.label.class('flex flex-col gap-1.5').children(
          h.span.class('text-xs font-medium text-secondary').children('Typed note'),
          h.textarea
            .disabled(!canEdit)
            .attr('rows', h.props.compact ? '2' : '3')
            .attr('placeholder', 'Jot reminders, shopping items, or pickup notes...')
            .class(
              'touch-target w-full rounded-xl border border-rule bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-action focus:bg-paper'
            )
            .value(current.text)
            .on('input', ({ value }) => InkScratchpadMessage.UpdatedText({ text: value }))
        ),
        h.div.class('flex flex-wrap items-center justify-between gap-3').children(
          h.div.class('text-xs text-muted').children(
            Option.match(model.errorText, {
              onSome: (err) => h.span.class('font-medium text-danger').children(err),
              onNone: () =>
                Option.match(model.statusText, {
                  onSome: (status) => h.span.class('font-medium text-success').children(status),
                  onNone: () =>
                    isLoading
                      ? 'Loading note...'
                      : !canEdit && !isSaving
                        ? 'Could not load this note'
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
            .disabled(isSaving || !model.dirty || Option.isSome(model.activePointer))
            .class(
              'touch-target inline-flex items-center justify-center rounded-lg bg-action px-5 py-2.5 text-sm font-medium text-on-action hover:bg-action-hover disabled:opacity-40'
            )
            .on('click', InkScratchpadMessage.ClickedSave())
            .children(isSaving ? 'Saving...' : 'Save Note')
        )
      )
  },
})
