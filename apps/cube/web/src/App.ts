import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import {
  ALL_COLORS,
  ao5Ms,
  appendSolve,
  applyMove,
  applyMoves,
  AuthStatus,
  autoFillRemainingColor,
  bestSolveMs,
  BLANK_PAINT_CUBE,
  CoachStep,
  COLOR_NAMES,
  countColors,
  CubeState,
  defaultProgress,
  describeMove,
  DrillId,
  DRILLS,
  formatDurationMs,
  formatMoves,
  generateScrambleFromSeed,
  getCoachStep,
  incrementDrillRep,
  invertMove,
  isCubeSolved,
  LessonId,
  LESSONS,
  markLessonComplete,
  meanSolveMs,
  Move,
  moveDirection,
  moveFace,
  PaintColor,
  ProfileProgress,
  removeSolve,
  SOLVED_CUBE,
  StickerColor,
  toCubeState,
  validateCubeState,
} from '@garage/cube'
import type { AlgorithmDrill, Lesson } from '@garage/cube'
import {
  ApplyTheme,
  BrowserThemeChange,
  defaultSuiteThemeSettings,
  nextThemePreference,
  systemThemeSubscription,
  themeLabels,
  ThemeState,
} from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Str from 'effect/String'

import {
  ConnectSyncProfile,
  DisconnectSyncProfile,
  LoadSyncSession,
  SyncCompleteLesson,
  SyncDeleteSolve,
  SyncRecordDrillRep,
  SyncRecordSolve,
} from './api.js'
import { renderCube3D } from './components/Cube3D.js'

const AppTab = Schema.Literals(['learn', 'coach', 'drills', 'timer'])

// All 18 WCA moves arranged in 3 rows of 6: Row 1 CW, Row 2 CCW (Shift), Row 3 180°
const FACE_GRID_MOVES: ReadonlyArray<Move> = [
  'R',
  'U',
  'F',
  'L',
  'D',
  'B',
  "R'",
  "U'",
  "F'",
  "L'",
  "D'",
  "B'",
  'R2',
  'U2',
  'F2',
  'L2',
  'D2',
  'B2',
]

// Natural reading order across all 6 faces: Top (U), Front (F), Right (R), Back (B), Left (L), Bottom (D)
const PAINT_ORDER: ReadonlyArray<number> = [
  0, 1, 2, 3, 8, 9, 10, 11, 4, 5, 6, 7, 20, 21, 22, 23, 16, 17, 18, 19, 12, 13, 14, 15,
]

interface PaintCamera {
  readonly rotX: number
  readonly rotY: number
  readonly label: string
}

const paintCameraForSticker = (stickerIdx: number): PaintCamera => {
  if (stickerIdx < 4) {
    return { rotX: -66, rotY: 0, label: 'Top (U)' }
  }
  if (stickerIdx < 8) {
    return { rotX: -14, rotY: -90, label: 'Right (R)' }
  }
  if (stickerIdx < 12) {
    return { rotX: -14, rotY: 0, label: 'Front (F)' }
  }
  if (stickerIdx < 16) {
    return { rotX: 66, rotY: 0, label: 'Bottom (D)' }
  }
  if (stickerIdx < 20) {
    return { rotX: -14, rotY: 90, label: 'Left (L)' }
  }
  return { rotX: -14, rotY: 180, label: 'Back (B)' }
}

const nextUnpaintedPos = (stickers: ReadonlyArray<PaintColor>, afterPos: number): number => {
  for (let offset = 1; offset <= PAINT_ORDER.length; offset++) {
    const pos = (afterPos + offset) % PAINT_ORDER.length
    const idx = PAINT_ORDER[pos]
    if (idx !== undefined && stickers[idx] === '_') {
      return pos
    }
  }
  return Math.min(PAINT_ORDER.length - 1, afterPos + 1)
}

const Message = UiSchema.TaggedEnum({
  SelectTab: { tab: AppTab },
  CycleTheme: {},
  BrowserThemeChanged: { change: BrowserThemeChange },
  SetCamera: { rotX: Schema.Finite, rotY: Schema.Finite },
  NudgeCamera: { dx: Schema.Finite, dy: Schema.Finite },
  DragStart: { x: Schema.Finite, y: Schema.Finite },
  DragMove: { x: Schema.Finite, y: Schema.Finite },
  DragEnd: {},
  FinishTurnAnimation: { seq: Schema.Finite },
  ToggleNet: {},
  SelectLesson: { lessonId: LessonId },
  LessonStepForward: {},
  LessonStepBack: {},
  LessonReset: {},
  LessonTogglePlay: {},
  LessonPlayTick: {},
  MarkLessonDone: { lessonId: LessonId },
  ApplyManualMove: { move: Move },
  ScrambleCoach: {},
  ResetCoachCube: {},
  CoachApplyNextMove: {},
  CoachUndoMove: {},
  CoachApplyFullStep: {},
  OpenPaintMode: {},
  ClosePaintMode: {},
  PaintSelectSticker: { index: Schema.Finite },
  PaintColorAtCursor: { color: StickerColor },
  PaintFillCurrentFace: { color: StickerColor },
  PaintStepBack: {},
  PaintResetBlank: {},
  PaintLoadSolved: {},
  PaintApplyToCoach: {},
  SelectDrill: { drillId: DrillId },
  DrillInputMove: { move: Move },
  DrillStepNext: {},
  DrillStepBack: {},
  ResetDrill: {},
  TimerNewScramble: {},
  TimerToggle: {},
  TimerTick: {},
  DeleteSolve: { solveId: Schema.String },
  ToggleSyncPanel: {},
  ToggleShortcutsPanel: {},
  StepLessonBy: { delta: Schema.Finite },
  StepDrillBy: { delta: Schema.Finite },
  ChangeSyncCode: { value: Schema.String },
  ChangeSyncPin: { value: Schema.String },
  SubmitSyncConnect: {},
  SubmitSyncDisconnect: {},
  SyncSessionLoaded: { auth: AuthStatus, progress: Schema.NullOr(ProfileProgress) },
  SyncConnected: { auth: AuthStatus, progress: ProfileProgress },
  SyncDisconnected: { auth: AuthStatus },
  ProgressSynced: { progress: ProfileProgress },
  SyncFailed: { error: Schema.String },
})

const TurnAnimSchema = Schema.Struct({
  move: Move,
  beforeCube: CubeState,
  seq: Schema.Finite,
})

const Model = Schema.Struct({
  tab: AppTab,
  theme: ThemeState,
  rotX: Schema.Finite,
  rotY: Schema.Finite,
  dragging: Schema.Boolean,
  dragLastX: Schema.Finite,
  dragLastY: Schema.Finite,
  turnSeq: Schema.Finite,
  turnAnim: Schema.NullOr(TurnAnimSchema),
  showNet: Schema.Boolean,
  lessonId: LessonId,
  lessonCursor: Schema.Finite,
  lessonPlaying: Schema.Boolean,
  coachCube: CubeState,
  coachLastMove: Schema.NullOr(Move),
  coachHistory: Schema.Array(Move),
  coachStep: CoachStep,
  coachCursor: Schema.Finite,
  paintMode: Schema.Boolean,
  paintCube: Schema.Array(PaintColor),
  paintPos: Schema.Finite,
  scrambleSeed: Schema.Finite,
  drillId: DrillId,
  drillCube: CubeState,
  drillCursor: Schema.Finite,
  drillHalfPending: Schema.Boolean,
  drillLastMove: Schema.NullOr(Move),
  drillMistake: Schema.String,
  drillJustCompleted: Schema.Boolean,
  timerScramble: Schema.Array(Move),
  timerRunning: Schema.Boolean,
  timerElapsedMs: Schema.Finite,
  progress: ProfileProgress,
  auth: AuthStatus,
  syncPanelOpen: Schema.Boolean,
  shortcutsOpen: Schema.Boolean,
  syncCodeInput: Schema.String,
  syncPinInput: Schema.String,
  syncBusy: Schema.Boolean,
  syncError: Schema.String,
})
type Model = typeof Model.Type

const FALLBACK_LESSON: Lesson = {
  id: 'notation',
  stepNumber: 0,
  title: 'Cube Notation & Triggers',
  subtitle: 'Read R, U, F and master the 4-move Right Trigger',
  goal: 'Learn cube notation.',
  keyRule: "Do R U R' U' 6 times to return to solved.",
  algorithmName: 'Right Trigger',
  moves: ['R', 'U', "R'", "U'"],
  demoStart: SOLVED_CUBE,
}

const FALLBACK_DRILL: AlgorithmDrill = {
  id: 'right-trigger',
  name: 'Right Trigger',
  category: 'Foundation',
  description: 'Core 4-move trigger.',
  moves: ['R', 'U', "R'", "U'"],
  targetReps: 6,
}

const findLesson = (id: LessonId): Lesson =>
  Option.getOrElse(
    Arr.findFirst(LESSONS, (lesson) => lesson.id === id),
    () => FALLBACK_LESSON
  )

const findDrill = (id: DrillId): AlgorithmDrill =>
  Option.getOrElse(
    Arr.findFirst(DRILLS, (drill) => drill.id === id),
    () => FALLBACK_DRILL
  )

const preventDragScroll = (event: TouchEvent) => {
  if (event.cancelable) {
    event.preventDefault()
  }
}

const pointerMoveStream = Stream.callback<typeof Message.Type>((queue) => {
  const onMove = (event: PointerEvent) => {
    Queue.offerUnsafe(queue, Message.DragMove({ x: event.clientX, y: event.clientY }))
  }
  return Effect.acquireRelease(
    Effect.sync(() => {
      if (typeof window !== 'undefined') {
        window.addEventListener('pointermove', onMove, { passive: true })
        window.addEventListener('touchmove', preventDragScroll, { passive: false })
      }
    }),
    () =>
      Effect.sync(() => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('touchmove', preventDragScroll)
        }
      })
  )
})

const matchProgressWrite = Command.match({
  onSuccess: (progress: ProfileProgress) => Message.ProgressSynced({ progress }),
  onFailure: ({ message: error }: { readonly message: string }) => Message.SyncFailed({ error }),
})

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI host mounts components in the framework's native form.
export const App = Html.component({
  name: 'CubeCoachApp',
  props: Schema.Struct({
    initialSeed: Schema.Finite,
    initialTheme: Schema.optionalKey(ThemeState),
  }),
  model: Model,
  message: Message,
}).make({
  init: ($) => {
    const initialScramble = generateScrambleFromSeed({ seed: $.props.initialSeed, length: 10 })
    const initialCoachCube = applyMoves(SOLVED_CUBE, initialScramble)
    const theme = $.props.initialTheme ?? { preference: 'system', systemDark: false }
    const initialModel: Model = {
      tab: 'learn',
      theme,
      rotX: -26,
      rotY: -36,
      dragging: false,
      dragLastX: 0,
      dragLastY: 0,
      turnSeq: 0,
      turnAnim: null,
      showNet: false,
      lessonId: 'notation',
      lessonCursor: 0,
      lessonPlaying: false,
      coachCube: initialCoachCube,
      coachLastMove: null,
      coachHistory: [],
      coachStep: getCoachStep(initialCoachCube),
      coachCursor: 0,
      paintMode: false,
      paintCube: BLANK_PAINT_CUBE,
      paintPos: 0,
      scrambleSeed: $.props.initialSeed + 1,
      drillId: 'right-trigger',
      drillCube: SOLVED_CUBE,
      drillCursor: 0,
      drillHalfPending: false,
      drillLastMove: null,
      drillMistake: '',
      drillJustCompleted: false,
      timerScramble: initialScramble,
      timerRunning: false,
      timerElapsedMs: 0,
      progress: defaultProgress(0),
      auth: { syncCode: '', authenticated: false, hasPin: false },
      syncPanelOpen: false,
      shortcutsOpen: false,
      syncCodeInput: '',
      syncPinInput: '',
      syncBusy: false,
      syncError: '',
    }
    return $.set(initialModel).run(
      ApplyTheme.make({ state: theme, settings: defaultSuiteThemeSettings, save: false }).pipe(Command.asNoop),
      LoadSyncSession.make({}).pipe(
        Command.match({
          onSuccess: ({ auth, progress }) => Message.SyncSessionLoaded({ auth, progress }),
          onFailure: () => Message.SyncFailed({ error: '' }),
        })
      )
    )
  },
  update: {
    SelectTab: ($, { tab }) =>
      $.evolve({ tab, paintMode: false, lessonPlaying: false, timerRunning: false, turnAnim: null }),
    CycleTheme: ($) => {
      const theme = { ...$.model.theme, preference: nextThemePreference($.model.theme.preference) }
      return $.evolve({ theme }).run(
        ApplyTheme.make({ state: theme, settings: defaultSuiteThemeSettings, save: true }).pipe(Command.asNoop)
      )
    },
    BrowserThemeChanged: ($, { change }) => {
      const theme = Match.valueTags(change, {
        SystemChanged: ({ systemDark }) => ({ ...$.model.theme, systemDark }),
        PreferenceChanged: ({ preference }) => ({ ...$.model.theme, preference }),
        PaletteChanged: () => $.model.theme,
      })
      return $.evolve({ theme }).run(
        ApplyTheme.make({ state: theme, settings: defaultSuiteThemeSettings, save: false }).pipe(Command.asNoop)
      )
    },
    SetCamera: ($, { rotX, rotY }) => $.evolve({ rotX, rotY }),
    NudgeCamera: ($, { dx, dy }) =>
      $.evolve({
        rotX: Math.max(-85, Math.min(85, $.model.rotX + dx)),
        rotY: $.model.rotY + dy,
      }),
    DragStart: ($, { x, y }) =>
      $.evolve({
        dragging: true,
        dragLastX: x,
        dragLastY: y,
      }),
    DragMove: ($, { x, y }) => {
      if (!$.model.dragging) {
        return $.model
      }
      const dx = x - $.model.dragLastX
      const dy = y - $.model.dragLastY
      return $.evolve({
        rotX: Math.max(-85, Math.min(85, $.model.rotX - dy * 0.75)),
        rotY: $.model.rotY + dx * 0.85,
        dragLastX: x,
        dragLastY: y,
      })
    },
    DragEnd: ($) => ($.model.dragging ? $.evolve({ dragging: false }) : $.model),
    FinishTurnAnimation: ($, { seq }) =>
      $.model.turnAnim !== null && $.model.turnAnim.seq === seq ? $.evolve({ turnAnim: null }) : $.model,
    ToggleNet: ($) => $.evolve({ showNet: !$.model.showNet }),

    SelectLesson: ($, { lessonId }) => $.evolve({ lessonId, lessonCursor: 0, lessonPlaying: false, turnAnim: null }),
    LessonStepForward: ($) => {
      const lesson = findLesson($.model.lessonId)
      const move = lesson.moves[$.model.lessonCursor]
      if (move === undefined) {
        return $.evolve({ lessonPlaying: false })
      }
      const beforeCube = applyMoves(lesson.demoStart, Arr.take(lesson.moves, $.model.lessonCursor))
      const next = $.model.lessonCursor + 1
      const seq = $.model.turnSeq + 1
      return $.evolve({
        lessonCursor: next,
        lessonPlaying: next < lesson.moves.length ? $.model.lessonPlaying : false,
        turnSeq: seq,
        turnAnim: { move, beforeCube, seq },
      })
    },
    LessonStepBack: ($) => {
      if ($.model.lessonCursor <= 0) {
        return $.model
      }
      const lesson = findLesson($.model.lessonId)
      const undone = lesson.moves[$.model.lessonCursor - 1]
      const beforeCube = applyMoves(lesson.demoStart, Arr.take(lesson.moves, $.model.lessonCursor))
      const seq = $.model.turnSeq + 1
      return $.evolve({
        lessonCursor: $.model.lessonCursor - 1,
        lessonPlaying: false,
        turnSeq: seq,
        turnAnim: undone !== undefined ? { move: invertMove(undone), beforeCube, seq } : null,
      })
    },
    LessonReset: ($) => $.evolve({ lessonCursor: 0, lessonPlaying: false, turnAnim: null }),
    LessonTogglePlay: ($) => {
      const lesson = findLesson($.model.lessonId)
      const restart = $.model.lessonCursor >= lesson.moves.length
      return $.evolve({
        lessonPlaying: !$.model.lessonPlaying,
        lessonCursor: restart && !$.model.lessonPlaying ? 0 : $.model.lessonCursor,
      })
    },
    LessonPlayTick: ($) => {
      const lesson = findLesson($.model.lessonId)
      const move = lesson.moves[$.model.lessonCursor]
      if (move === undefined) {
        return $.evolve({ lessonPlaying: false })
      }
      const beforeCube = applyMoves(lesson.demoStart, Arr.take(lesson.moves, $.model.lessonCursor))
      const next = $.model.lessonCursor + 1
      const seq = $.model.turnSeq + 1
      return $.evolve({
        lessonCursor: next,
        lessonPlaying: next < lesson.moves.length,
        turnSeq: seq,
        turnAnim: { move, beforeCube, seq },
      })
    },
    MarkLessonDone: ($, { lessonId }) => {
      const nextProgress = markLessonComplete($.model.progress, lessonId, $.model.progress.updatedAtMs + 1)
      const next = $.evolve({ progress: nextProgress })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(SyncCompleteLesson.make({ lessonId }).pipe(matchProgressWrite))
    },

    ApplyManualMove: ($, { move }) => {
      const nextCube = applyMove($.model.coachCube, move)
      const seq = $.model.turnSeq + 1
      return $.evolve({
        coachCube: nextCube,
        coachLastMove: move,
        coachHistory: [...$.model.coachHistory, move],
        coachStep: getCoachStep(nextCube),
        coachCursor: 0,
        turnSeq: seq,
        turnAnim: { move, beforeCube: $.model.coachCube, seq },
      })
    },
    ScrambleCoach: ($) => {
      const seed = $.model.scrambleSeed
      const moves = generateScrambleFromSeed({ seed, length: 10 })
      const nextCube = applyMoves(SOLVED_CUBE, moves)
      return $.evolve({
        coachCube: nextCube,
        coachLastMove: null,
        coachHistory: [],
        coachStep: getCoachStep(nextCube),
        coachCursor: 0,
        turnAnim: null,
        scrambleSeed: seed + 1,
      })
    },
    ResetCoachCube: ($) =>
      $.evolve({
        coachCube: SOLVED_CUBE,
        coachLastMove: null,
        coachHistory: [],
        coachStep: getCoachStep(SOLVED_CUBE),
        coachCursor: 0,
        turnAnim: null,
      }),
    CoachApplyNextMove: ($) => {
      const step = $.model.coachStep
      const move = step.moves[$.model.coachCursor]
      if (move === undefined) {
        return $.evolve({ coachStep: getCoachStep($.model.coachCube), coachCursor: 0 })
      }
      const nextCube = applyMove($.model.coachCube, move)
      const nextCursor = $.model.coachCursor + 1
      const finishedStep = nextCursor >= step.moves.length
      const seq = $.model.turnSeq + 1
      return $.evolve({
        coachCube: nextCube,
        coachLastMove: move,
        coachHistory: [...$.model.coachHistory, move],
        coachStep: finishedStep ? getCoachStep(nextCube) : step,
        coachCursor: finishedStep ? 0 : nextCursor,
        turnSeq: seq,
        turnAnim: { move, beforeCube: $.model.coachCube, seq },
      })
    },
    CoachUndoMove: ($) => {
      const last = Arr.last($.model.coachHistory)
      if (Option.isNone(last)) {
        return $.model
      }
      const inv = invertMove(last.value)
      const nextCube = applyMove($.model.coachCube, inv)
      const nextHistory = Arr.dropRight($.model.coachHistory, 1)
      const seq = $.model.turnSeq + 1
      if ($.model.coachCursor > 0) {
        return $.evolve({
          coachCube: nextCube,
          coachLastMove: inv,
          coachHistory: nextHistory,
          coachCursor: $.model.coachCursor - 1,
          turnSeq: seq,
          turnAnim: { move: inv, beforeCube: $.model.coachCube, seq },
        })
      }
      return $.evolve({
        coachCube: nextCube,
        coachLastMove: inv,
        coachHistory: nextHistory,
        coachStep: getCoachStep(nextCube),
        coachCursor: 0,
        turnSeq: seq,
        turnAnim: { move: inv, beforeCube: $.model.coachCube, seq },
      })
    },
    CoachApplyFullStep: ($) => {
      const remaining = Arr.drop($.model.coachStep.moves, $.model.coachCursor)
      if (remaining.length === 0) {
        return $.evolve({ coachStep: getCoachStep($.model.coachCube), coachCursor: 0 })
      }
      const nextCube = applyMoves($.model.coachCube, remaining)
      const last = Option.getOrNull(Arr.last(remaining))
      return $.evolve({
        coachCube: nextCube,
        coachLastMove: last,
        coachHistory: [...$.model.coachHistory, ...remaining],
        coachStep: getCoachStep(nextCube),
        coachCursor: 0,
        turnAnim: null,
      })
    },
    OpenPaintMode: ($) => {
      const cam = paintCameraForSticker(PAINT_ORDER[0] ?? 0)
      return $.evolve({
        tab: 'coach',
        paintMode: true,
        paintCube: BLANK_PAINT_CUBE,
        paintPos: 0,
        turnAnim: null,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    ClosePaintMode: ($) => $.evolve({ paintMode: false, rotX: -26, rotY: -36 }),
    PaintSelectSticker: ($, { index }) => {
      const pos = Option.getOrElse(
        Arr.findFirstIndex(PAINT_ORDER, (i) => i === index),
        () => $.model.paintPos
      )
      const cam = paintCameraForSticker(index)
      return $.evolve({ paintPos: pos, rotX: cam.rotX, rotY: cam.rotY })
    },
    PaintColorAtCursor: ($, { color }) => {
      const targetIdx = PAINT_ORDER[$.model.paintPos] ?? 0
      const updated = Arr.map($.model.paintCube, (c, i) => (i === targetIdx ? color : c))
      const withAutoFill = Option.getOrElse(autoFillRemainingColor(updated), () => updated)
      const nextPos = nextUnpaintedPos(withAutoFill, $.model.paintPos)
      const cam = paintCameraForSticker(PAINT_ORDER[nextPos] ?? 0)
      return $.evolve({
        paintCube: withAutoFill,
        paintPos: nextPos,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    PaintFillCurrentFace: ($, { color }) => {
      const targetIdx = PAINT_ORDER[$.model.paintPos] ?? 0
      const faceStart = Math.floor(targetIdx / 4) * 4
      const updated = Arr.map($.model.paintCube, (c, i) => (i >= faceStart && i < faceStart + 4 ? color : c))
      const withAutoFill = Option.getOrElse(autoFillRemainingColor(updated), () => updated)
      const nextPos = nextUnpaintedPos(withAutoFill, Math.floor($.model.paintPos / 4) * 4 + 3)
      const cam = paintCameraForSticker(PAINT_ORDER[nextPos] ?? 0)
      return $.evolve({
        paintCube: withAutoFill,
        paintPos: nextPos,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    PaintStepBack: ($) => {
      const prevPos = Math.max(0, $.model.paintPos - 1)
      const prevIdx = PAINT_ORDER[prevPos] ?? 0
      const updated = Arr.map($.model.paintCube, (c, i) => (i === prevIdx ? ('_' as const) : c))
      const cam = paintCameraForSticker(prevIdx)
      return $.evolve({
        paintCube: updated,
        paintPos: prevPos,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    PaintResetBlank: ($) => {
      const cam = paintCameraForSticker(PAINT_ORDER[0] ?? 0)
      return $.evolve({ paintCube: BLANK_PAINT_CUBE, paintPos: 0, rotX: cam.rotX, rotY: cam.rotY })
    },
    PaintLoadSolved: ($) => $.evolve({ paintCube: SOLVED_CUBE, paintPos: 0 }),
    PaintApplyToCoach: ($) => {
      const full = toCubeState($.model.paintCube)
      if (Option.isNone(full)) {
        return $.model
      }
      const check = validateCubeState(full.value)
      if (!check.valid) {
        return $.model
      }
      return $.evolve({
        coachCube: full.value,
        coachLastMove: null,
        coachHistory: [],
        coachStep: getCoachStep(full.value),
        coachCursor: 0,
        paintMode: false,
        turnAnim: null,
        rotX: -26,
        rotY: -36,
      })
    },

    SelectDrill: ($, { drillId }) =>
      $.evolve({
        drillId,
        drillCube: SOLVED_CUBE,
        drillCursor: 0,
        drillHalfPending: false,
        drillLastMove: null,
        drillMistake: '',
        drillJustCompleted: false,
        turnAnim: null,
      }),
    ResetDrill: ($) =>
      $.evolve({
        drillCube: SOLVED_CUBE,
        drillCursor: 0,
        drillHalfPending: false,
        drillLastMove: null,
        drillMistake: '',
        drillJustCompleted: false,
        turnAnim: null,
      }),
    DrillStepNext: ($) => {
      const drill = findDrill($.model.drillId)
      const expected = drill.moves[$.model.drillCursor]
      if (expected === undefined) {
        return $.model
      }
      const move = $.model.drillHalfPending ? moveFace(expected) : expected
      const nextCube = applyMove($.model.drillCube, move)
      const nextCursor = $.model.drillCursor + 1
      const seq = $.model.turnSeq + 1
      const turnAnim = { move, beforeCube: $.model.drillCube, seq }
      if (nextCursor < drill.moves.length) {
        return $.evolve({
          drillCube: nextCube,
          drillCursor: nextCursor,
          drillHalfPending: false,
          drillLastMove: move,
          drillMistake: '',
          drillJustCompleted: false,
          turnSeq: seq,
          turnAnim,
        })
      }
      const nextProgress = incrementDrillRep($.model.progress, drill.id, $.model.progress.updatedAtMs + 1)
      const next = $.evolve({
        drillCube: nextCube,
        drillCursor: 0,
        drillHalfPending: false,
        drillLastMove: move,
        drillMistake: '',
        drillJustCompleted: true,
        turnSeq: seq,
        turnAnim,
        progress: nextProgress,
      })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(SyncRecordDrillRep.make({ drillId: drill.id }).pipe(matchProgressWrite))
    },
    DrillStepBack: ($) => {
      const drill = findDrill($.model.drillId)
      if ($.model.drillHalfPending) {
        const expected = drill.moves[$.model.drillCursor]
        if (expected === undefined) {
          return $.model
        }
        const inv = invertMove(moveFace(expected))
        const seq = $.model.turnSeq + 1
        return $.evolve({
          drillCube: applyMove($.model.drillCube, inv),
          drillHalfPending: false,
          drillLastMove: inv,
          drillMistake: '',
          turnSeq: seq,
          turnAnim: { move: inv, beforeCube: $.model.drillCube, seq },
        })
      }
      if ($.model.drillCursor <= 0) {
        return $.model
      }
      const prevMove = drill.moves[$.model.drillCursor - 1]
      if (prevMove === undefined) {
        return $.model
      }
      const inv = invertMove(prevMove)
      const seq = $.model.turnSeq + 1
      return $.evolve({
        drillCube: applyMove($.model.drillCube, inv),
        drillCursor: $.model.drillCursor - 1,
        drillHalfPending: false,
        drillLastMove: inv,
        drillMistake: '',
        drillJustCompleted: false,
        turnSeq: seq,
        turnAnim: { move: inv, beforeCube: $.model.drillCube, seq },
      })
    },
    DrillInputMove: ($, { move }) => {
      const drill = findDrill($.model.drillId)
      const expected = drill.moves[$.model.drillCursor]
      if (expected === undefined) {
        return $.model
      }
      const isDoubleExpected = moveDirection(expected) === 'double'
      const isQuarterOnExpectedFace =
        isDoubleExpected && moveFace(move) === moveFace(expected) && moveDirection(move) !== 'double'

      if (isQuarterOnExpectedFace && !$.model.drillHalfPending) {
        const nextCube = applyMove($.model.drillCube, move)
        const seq = $.model.turnSeq + 1
        return $.evolve({
          drillCube: nextCube,
          drillHalfPending: true,
          drillLastMove: move,
          drillMistake: '',
          drillJustCompleted: false,
          turnSeq: seq,
          turnAnim: { move, beforeCube: $.model.drillCube, seq },
        })
      }

      const matches = expected === move || (isQuarterOnExpectedFace && $.model.drillHalfPending)
      if (!matches) {
        return $.evolve({
          drillMistake: $.model.drillHalfPending
            ? `Press ${moveFace(expected)} one more time to finish ${expected}`
            : `Expected ${expected}, got ${move}`,
          drillJustCompleted: false,
        })
      }

      const nextCube = applyMove($.model.drillCube, move)
      const nextCursor = $.model.drillCursor + 1
      const seq = $.model.turnSeq + 1
      const turnAnim = { move, beforeCube: $.model.drillCube, seq }
      if (nextCursor < drill.moves.length) {
        return $.evolve({
          drillCube: nextCube,
          drillCursor: nextCursor,
          drillHalfPending: false,
          drillLastMove: move,
          drillMistake: '',
          drillJustCompleted: false,
          turnSeq: seq,
          turnAnim,
        })
      }
      const nextProgress = incrementDrillRep($.model.progress, drill.id, $.model.progress.updatedAtMs + 1)
      const next = $.evolve({
        drillCube: nextCube,
        drillCursor: 0,
        drillHalfPending: false,
        drillLastMove: move,
        drillMistake: '',
        drillJustCompleted: true,
        turnSeq: seq,
        turnAnim,
        progress: nextProgress,
      })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(SyncRecordDrillRep.make({ drillId: drill.id }).pipe(matchProgressWrite))
    },

    TimerNewScramble: ($) => {
      const seed = $.model.scrambleSeed
      return $.evolve({
        timerScramble: generateScrambleFromSeed({ seed, length: 10 }),
        scrambleSeed: seed + 1,
        timerRunning: false,
        timerElapsedMs: 0,
      })
    },
    TimerToggle: ($) => {
      if (!$.model.timerRunning) {
        return $.evolve({ timerRunning: true, timerElapsedMs: 0 })
      }
      const durationMs = Math.max(50, $.model.timerElapsedMs)
      const scramble = formatMoves($.model.timerScramble)
      const seed = $.model.scrambleSeed
      const nextScramble = generateScrambleFromSeed({ seed, length: 10 })
      const solveId = `local-${seed}-${durationMs}`
      const nextProgress = appendSolve(
        $.model.progress,
        { id: solveId, scramble, durationMs, createdAtMs: seed, dnf: false },
        seed
      )
      const next = $.evolve({
        timerRunning: false,
        timerScramble: nextScramble,
        scrambleSeed: seed + 1,
        progress: nextProgress,
      })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(SyncRecordSolve.make({ scramble, durationMs, dnf: false }).pipe(matchProgressWrite))
    },
    TimerTick: ($) => ($.model.timerRunning ? $.evolve({ timerElapsedMs: $.model.timerElapsedMs + 50 }) : $.model),
    DeleteSolve: ($, { solveId }) => {
      const nextProgress = removeSolve($.model.progress, solveId, $.model.progress.updatedAtMs + 1)
      const next = $.evolve({ progress: nextProgress })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(SyncDeleteSolve.make({ solveId }).pipe(matchProgressWrite))
    },

    ToggleSyncPanel: ($) => $.evolve({ syncPanelOpen: !$.model.syncPanelOpen, syncError: '' }),
    ToggleShortcutsPanel: ($) => $.evolve({ shortcutsOpen: !$.model.shortcutsOpen }),
    StepLessonBy: ($, { delta }) => {
      const idx = Option.getOrElse(
        Arr.findFirstIndex(LESSONS, (l) => l.id === $.model.lessonId),
        () => 0
      )
      const next = LESSONS[(idx + delta + LESSONS.length) % LESSONS.length]
      return next !== undefined
        ? $.evolve({ lessonId: next.id, lessonCursor: 0, lessonPlaying: false, turnAnim: null })
        : $.model
    },
    StepDrillBy: ($, { delta }) => {
      const idx = Option.getOrElse(
        Arr.findFirstIndex(DRILLS, (d) => d.id === $.model.drillId),
        () => 0
      )
      const next = DRILLS[(idx + delta + DRILLS.length) % DRILLS.length]
      return next !== undefined
        ? $.evolve({
            drillId: next.id,
            drillCube: SOLVED_CUBE,
            drillCursor: 0,
            drillHalfPending: false,
            drillLastMove: null,
            drillMistake: '',
            drillJustCompleted: false,
            turnAnim: null,
          })
        : $.model
    },
    ChangeSyncCode: ($, { value }) => $.evolve({ syncCodeInput: value, syncError: '' }),
    ChangeSyncPin: ($, { value }) => $.evolve({ syncPinInput: value, syncError: '' }),
    SubmitSyncConnect: ($) => {
      const syncCode = Str.trim($.model.syncCodeInput)
      if (syncCode.length < 3) {
        return $.evolve({ syncError: 'Enter a sync code (at least 3 letters/numbers).' })
      }
      return $.evolve({ syncBusy: true, syncError: '' }).run(
        ConnectSyncProfile.make({ syncCode, pin: Str.trim($.model.syncPinInput) }).pipe(
          Command.match({
            onSuccess: ({ auth, progress }) => Message.SyncConnected({ auth, progress }),
            onFailure: ({ message: error }) => Message.SyncFailed({ error }),
          })
        )
      )
    },
    SubmitSyncDisconnect: ($) =>
      $.evolve({ syncBusy: true, syncError: '' }).run(
        DisconnectSyncProfile.make({}).pipe(
          Command.match({
            onSuccess: (auth) => Message.SyncDisconnected({ auth }),
            onFailure: ({ message: error }) => Message.SyncFailed({ error }),
          })
        )
      ),
    SyncSessionLoaded: ($, { auth, progress }) =>
      $.evolve({
        auth,
        progress: progress ?? $.model.progress,
        syncCodeInput: auth.authenticated ? auth.syncCode : $.model.syncCodeInput,
      }),
    SyncConnected: ($, { auth, progress }) =>
      $.evolve({
        auth,
        progress,
        syncBusy: false,
        syncError: '',
        syncPanelOpen: false,
        syncPinInput: '',
      }),
    SyncDisconnected: ($, { auth }) =>
      $.evolve({
        auth,
        syncBusy: false,
        syncError: '',
        syncPinInput: '',
      }),
    ProgressSynced: ($, { progress }) => $.evolve({ progress, syncError: '' }),
    SyncFailed: ($, { error }) => $.evolve({ syncBusy: false, syncError: error }),
  },
  subscriptions: ({ model }) => [
    systemThemeSubscription('hub-theme')((change) => Message.BrowserThemeChanged({ change })),
    model.dragging && Subscription.make('cube-drag-move', pointerMoveStream),
    model.dragging && HtmlSubscription.onDocument('pointerup', () => Message.DragEnd()),
    model.dragging && HtmlSubscription.onDocument('pointercancel', () => Message.DragEnd()),
    model.turnAnim !== null &&
      Subscription.make(
        `cube-turn-${model.turnAnim.seq}`,
        Duration.millis(260).pipe(
          Effect.sleep,
          Effect.as(Message.FinishTurnAnimation({ seq: model.turnAnim.seq })),
          Stream.fromEffect
        )
      ),
    model.lessonPlaying &&
      Subscription.make('lesson-play', Stream.tick(Duration.millis(950)).pipe(Stream.as(Message.LessonPlayTick()))),
    model.timerRunning &&
      Subscription.make('timer-tick', Stream.tick(Duration.millis(50)).pipe(Stream.as(Message.TimerTick()))),
    !model.syncPanelOpen &&
      HtmlSubscription.shortcuts([
        { key: '1', mod: false, shift: false, message: Message.SelectTab({ tab: 'learn' }) },
        { key: '2', mod: false, shift: false, message: Message.SelectTab({ tab: 'coach' }) },
        { key: '3', mod: false, shift: false, message: Message.SelectTab({ tab: 'drills' }) },
        { key: '4', mod: false, shift: false, message: Message.SelectTab({ tab: 'timer' }) },
        { key: 'ArrowLeft', mod: false, shift: false, message: Message.NudgeCamera({ dx: 0, dy: -25 }) },
        { key: 'ArrowRight', mod: false, shift: false, message: Message.NudgeCamera({ dx: 0, dy: 25 }) },
        { key: 'ArrowUp', mod: false, shift: false, message: Message.NudgeCamera({ dx: 20, dy: 0 }) },
        { key: 'ArrowDown', mod: false, shift: false, message: Message.NudgeCamera({ dx: -20, dy: 0 }) },
        { key: '0', mod: false, shift: false, message: Message.SetCamera({ rotX: -26, rotY: -36 }) },
        { key: 'n', mod: false, shift: false, message: Message.ToggleNet() },
        { key: 't', mod: false, shift: false, message: Message.CycleTheme() },
        { key: '?', mod: false, shift: true, message: Message.ToggleShortcutsPanel() },
        { key: '/', mod: false, shift: false, message: Message.ToggleShortcutsPanel() },
        ...Match.value(model.tab).pipe(
          Match.when('learn', () => [
            { key: ' ', mod: false, shift: false, message: Message.LessonTogglePlay() },
            { key: '.', mod: false, shift: false, message: Message.LessonStepForward() },
            { key: 'j', mod: false, shift: false, message: Message.LessonStepForward() },
            { key: ',', mod: false, shift: false, message: Message.LessonStepBack() },
            { key: 'k', mod: false, shift: false, message: Message.LessonStepBack() },
            { key: 'Backspace', mod: false, shift: false, message: Message.LessonReset() },
            { key: '[', mod: false, shift: false, message: Message.StepLessonBy({ delta: -1 }) },
            { key: ']', mod: false, shift: false, message: Message.StepLessonBy({ delta: 1 }) },
            { key: 'Enter', mod: false, shift: false, message: Message.MarkLessonDone({ lessonId: model.lessonId }) },
          ]),
          Match.when('coach', () =>
            model.paintMode
              ? [
                  { key: 'w', mod: false, shift: false, message: Message.PaintColorAtCursor({ color: 'W' }) },
                  { key: 'y', mod: false, shift: false, message: Message.PaintColorAtCursor({ color: 'Y' }) },
                  { key: 'g', mod: false, shift: false, message: Message.PaintColorAtCursor({ color: 'G' }) },
                  { key: 'o', mod: false, shift: false, message: Message.PaintColorAtCursor({ color: 'O' }) },
                  { key: 'b', mod: false, shift: false, message: Message.PaintColorAtCursor({ color: 'B' }) },
                  { key: 'r', mod: false, shift: false, message: Message.PaintColorAtCursor({ color: 'R' }) },
                  { key: 'W', mod: false, shift: true, message: Message.PaintFillCurrentFace({ color: 'W' }) },
                  { key: 'Y', mod: false, shift: true, message: Message.PaintFillCurrentFace({ color: 'Y' }) },
                  { key: 'G', mod: false, shift: true, message: Message.PaintFillCurrentFace({ color: 'G' }) },
                  { key: 'O', mod: false, shift: true, message: Message.PaintFillCurrentFace({ color: 'O' }) },
                  { key: 'B', mod: false, shift: true, message: Message.PaintFillCurrentFace({ color: 'B' }) },
                  { key: 'R', mod: false, shift: true, message: Message.PaintFillCurrentFace({ color: 'R' }) },
                  { key: 'Backspace', mod: false, shift: false, message: Message.PaintStepBack() },
                  { key: 'Enter', mod: false, shift: false, message: Message.PaintApplyToCoach() },
                  { key: 'Escape', mod: false, shift: false, message: Message.ClosePaintMode() },
                ]
              : [
                  { key: ' ', mod: false, shift: false, message: Message.CoachApplyNextMove() },
                  { key: '.', mod: false, shift: false, message: Message.CoachApplyNextMove() },
                  { key: 'j', mod: false, shift: false, message: Message.CoachApplyNextMove() },
                  { key: ',', mod: false, shift: false, message: Message.CoachUndoMove() },
                  { key: 'k', mod: false, shift: false, message: Message.CoachUndoMove() },
                  { key: 'Enter', mod: false, shift: false, message: Message.CoachApplyFullStep() },
                  { key: 's', mod: false, shift: false, message: Message.ScrambleCoach() },
                  { key: 'm', mod: false, shift: false, message: Message.OpenPaintMode() },
                  { key: 'Backspace', mod: false, shift: false, message: Message.ResetCoachCube() },
                  { key: 'r', mod: false, shift: false, message: Message.ApplyManualMove({ move: 'R' }) },
                  { key: 'R', mod: false, shift: true, message: Message.ApplyManualMove({ move: "R'" }) },
                  { key: 'u', mod: false, shift: false, message: Message.ApplyManualMove({ move: 'U' }) },
                  { key: 'U', mod: false, shift: true, message: Message.ApplyManualMove({ move: "U'" }) },
                  { key: 'f', mod: false, shift: false, message: Message.ApplyManualMove({ move: 'F' }) },
                  { key: 'F', mod: false, shift: true, message: Message.ApplyManualMove({ move: "F'" }) },
                  { key: 'l', mod: false, shift: false, message: Message.ApplyManualMove({ move: 'L' }) },
                  { key: 'L', mod: false, shift: true, message: Message.ApplyManualMove({ move: "L'" }) },
                  { key: 'd', mod: false, shift: false, message: Message.ApplyManualMove({ move: 'D' }) },
                  { key: 'D', mod: false, shift: true, message: Message.ApplyManualMove({ move: "D'" }) },
                  { key: 'b', mod: false, shift: false, message: Message.ApplyManualMove({ move: 'B' }) },
                  { key: 'B', mod: false, shift: true, message: Message.ApplyManualMove({ move: "B'" }) },
                ]
          ),
          Match.when('drills', () => [
            { key: ' ', mod: false, shift: false, message: Message.DrillStepNext() },
            { key: '.', mod: false, shift: false, message: Message.DrillStepNext() },
            { key: 'j', mod: false, shift: false, message: Message.DrillStepNext() },
            { key: ',', mod: false, shift: false, message: Message.DrillStepBack() },
            { key: 'k', mod: false, shift: false, message: Message.DrillStepBack() },
            { key: '[', mod: false, shift: false, message: Message.StepDrillBy({ delta: -1 }) },
            { key: ']', mod: false, shift: false, message: Message.StepDrillBy({ delta: 1 }) },
            { key: 'Backspace', mod: false, shift: false, message: Message.ResetDrill() },
            { key: 'r', mod: false, shift: false, message: Message.DrillInputMove({ move: 'R' }) },
            { key: 'R', mod: false, shift: true, message: Message.DrillInputMove({ move: "R'" }) },
            { key: 'u', mod: false, shift: false, message: Message.DrillInputMove({ move: 'U' }) },
            { key: 'U', mod: false, shift: true, message: Message.DrillInputMove({ move: "U'" }) },
            { key: 'f', mod: false, shift: false, message: Message.DrillInputMove({ move: 'F' }) },
            { key: 'F', mod: false, shift: true, message: Message.DrillInputMove({ move: "F'" }) },
            { key: 'l', mod: false, shift: false, message: Message.DrillInputMove({ move: 'L' }) },
            { key: 'L', mod: false, shift: true, message: Message.DrillInputMove({ move: "L'" }) },
            { key: 'd', mod: false, shift: false, message: Message.DrillInputMove({ move: 'D' }) },
            { key: 'D', mod: false, shift: true, message: Message.DrillInputMove({ move: "D'" }) },
            { key: 'b', mod: false, shift: false, message: Message.DrillInputMove({ move: 'B' }) },
            { key: 'B', mod: false, shift: true, message: Message.DrillInputMove({ move: "B'" }) },
          ]),
          Match.when('timer', () => [
            { key: ' ', mod: false, shift: false, message: Message.TimerToggle() },
            { key: 's', mod: false, shift: false, message: Message.TimerNewScramble() },
          ]),
          Match.exhaustive
        ),
      ]),
  ],
  view: (h, model) => {
    const activeLesson = findLesson(model.lessonId)
    const activeDrill = findDrill(model.drillId)

    const visual = Match.value(model.tab).pipe(
      Match.when('learn', () => {
        const applied = Arr.take(activeLesson.moves, model.lessonCursor)
        const nextOrCurrent =
          model.lessonCursor > 0
            ? Option.fromNullishOr(activeLesson.moves[model.lessonCursor - 1])
            : Arr.head(activeLesson.moves)
        return {
          cube: applyMoves(activeLesson.demoStart, applied),
          activeMove: nextOrCurrent,
        }
      }),
      Match.when('coach', () => {
        if (model.paintMode) {
          return {
            cube: model.paintCube,
            activeMove: Option.none<Move>(),
          }
        }
        const nextMove = Option.fromNullishOr(model.coachStep.moves[model.coachCursor])
        return {
          cube: model.coachCube,
          activeMove: Option.isSome(nextMove) ? nextMove : Option.fromNullishOr(model.coachLastMove),
        }
      }),
      Match.when('drills', () => ({
        cube: model.drillCube,
        activeMove: Option.fromNullishOr(activeDrill.moves[model.drillCursor]),
      })),
      Match.when('timer', () => ({
        cube: applyMoves(SOLVED_CUBE, model.timerScramble),
        activeMove: Option.none<Move>(),
      })),
      Match.exhaustive
    )

    const { coachStep } = model
    const lessonCompleted = Arr.contains(model.progress.completedLessons, activeLesson.id)

    return h.div.class('cube-shell').children(
      h.header.class('topbar').children(
        h.div.class('brand').children(
          h.div
            .class('brand-mark')
            .attr('aria-hidden', 'true')
            .children(
              h.span.style({ background: 'var(--sticker-Y)' }),
              h.span.style({ background: 'var(--sticker-G)' }),
              h.span.style({ background: 'var(--sticker-O)' }),
              h.span.style({ background: 'var(--sticker-W)' })
            ),
          h.div.children(
            h.h1.class('brand-title').children('2×2 Cube Coach'),
            h.div.class('brand-sub').children('Visual Beginner Method · Garage')
          )
        ),
        h.nav
          .class('tabs')
          .attr('aria-label', 'Cube modes')
          .children(
            ...Arr.map(
              [
                { id: 'learn', label: '1. Learn' },
                { id: 'coach', label: '2. Guided Solve' },
                { id: 'drills', label: '3. Drills' },
                { id: 'timer', label: '4. Timer' },
              ] as const,
              ({ id, label }) =>
                h.button
                  .class(model.tab === id ? 'tab-btn tab-btn--active' : 'tab-btn')
                  .attr('type', 'button')
                  .on('click', () => Message.SelectTab({ tab: id }))
                  .children(label)
            )
          ),
        h.div.class('row').children(
          h.button
            .class('sync-pill')
            .attr('type', 'button')
            .attr('aria-label', 'Toggle keyboard shortcuts')
            .on('click', () => Message.ToggleShortcutsPanel())
            .children('⌨ ?'),
          h.button
            .class('sync-pill')
            .attr('type', 'button')
            .attr(
              'aria-label',
              `Theme: ${themeLabels[model.theme.preference]}. Switch to ${themeLabels[nextThemePreference(model.theme.preference)]}`
            )
            .on('click', () => Message.CycleTheme())
            .children(
              Match.value(model.theme.preference).pipe(
                Match.when('system', () => '◐ Auto'),
                Match.when('light', () => '☀ Light'),
                Match.when('dark', () => '☾ Dark'),
                Match.exhaustive
              )
            ),
          h.button
            .class('sync-pill')
            .attr('type', 'button')
            .on('click', () => Message.ToggleSyncPanel())
            .children(
              h.span.class(model.auth.authenticated ? 'sync-dot sync-dot--on' : 'sync-dot'),
              model.auth.authenticated ? `Synced: ${model.auth.syncCode}` : 'Sync Profile'
            )
        )
      ),

      model.shortcutsOpen
        ? h.section
            .class('shortcuts-panel')
            .attr('aria-label', 'Keyboard shortcuts')
            .children(
              h.div
                .class('shortcut-group')
                .children(
                  h.div.class('shortcut-group__title').children('Global & Camera'),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Switch tabs'), h.span.class('kbd').children('1–4')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Orbit 3D cube'), h.span.class('kbd').children('← ↑ ↓ →')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Reset camera'), h.span.class('kbd').children('0')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('2D Net / Theme'), h.span.class('kbd').children('N / T'))
                ),
              h.div
                .class('shortcut-group')
                .children(
                  h.div.class('shortcut-group__title').children('1. Learn'),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Play / Pause'), h.span.class('kbd').children('Space')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Prev / Next move'), h.span.class('kbd').children(', / .')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Prev / Next lesson'), h.span.class('kbd').children('[ / ]')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Complete / Reset'), h.span.class('kbd').children('Enter / ⌫'))
                ),
              h.div
                .class('shortcut-group')
                .children(
                  h.div.class('shortcut-group__title').children('2. Guided Solve & 3. Drills'),
                  h.div
                    .class('shortcut-row')
                    .children(
                      h.span.children('Turn faces (tap 2× for U2/R2)'),
                      h.span.class('kbd').children('R U F L D B')
                    ),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Counter-CW turn'), h.span.class('kbd').children('Shift + key')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Prev / Next move'), h.span.class('kbd').children(', / . or Space')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Switch drill / Reset'), h.span.class('kbd').children('[ ] / ⌫'))
                ),
              h.div
                .class('shortcut-group')
                .children(
                  h.div.class('shortcut-group__title').children('4. Timer'),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('Start / Stop'), h.span.class('kbd').children('Space')),
                  h.div
                    .class('shortcut-row')
                    .children(h.span.children('New scramble'), h.span.class('kbd').children('S')),
                  h.div.class('shortcut-row').children(h.span.children('Close help'), h.span.class('kbd').children('?'))
                )
            )
        : undefined,

      model.syncPanelOpen
        ? h.section
            .class('sync-panel')
            .attr('aria-label', 'Cloud Sync')
            .children(
              h.div.class('field').children(
                h.label.attr('for', 'sync-code').children('Sync Code'),
                h.input
                  .id('sync-code')
                  .attr('type', 'text')
                  .attr('placeholder', 'e.g. jordan')
                  .prop('value', model.syncCodeInput)
                  .on('input', ({ value }) => Message.ChangeSyncCode({ value }))
              ),
              h.div.class('field').children(
                h.label.attr('for', 'sync-pin').children('Optional PIN (4+ chars)'),
                h.input
                  .id('sync-pin')
                  .attr('type', 'password')
                  .attr('placeholder', 'optional')
                  .prop('value', model.syncPinInput)
                  .on('input', ({ value }) => Message.ChangeSyncPin({ value }))
              ),
              h.button
                .class('btn btn--primary')
                .attr('type', 'button')
                .prop('disabled', model.syncBusy)
                .on('click', () => Message.SubmitSyncConnect())
                .children(model.syncBusy ? 'Connecting…' : 'Connect & Sync'),
              model.auth.authenticated
                ? h.button
                    .class('btn')
                    .attr('type', 'button')
                    .prop('disabled', model.syncBusy)
                    .on('click', () => Message.SubmitSyncDisconnect())
                    .children('Disconnect')
                : undefined,
              model.syncError !== '' ? h.p.class('error-text').children(model.syncError) : undefined,
              h.p
                .class('muted')
                .children(
                  'Use the same sync code on another phone or laptop to pick up lessons, drill reps, and solve times.'
                )
            )
        : undefined,

      h.main.class('workspace').children(
        h.section.class('card stage-card').children(
          renderCube3D({
            h,
            cube: visual.cube,
            rotX: model.rotX,
            rotY: model.rotY,
            dragging: model.dragging,
            activeMove: visual.activeMove,
            turnAnim: model.paintMode ? Option.none() : Option.fromNullishOr(model.turnAnim),
            showNet: model.showNet,
            highlightStickers:
              model.tab === 'coach' && !model.paintMode && model.coachCursor === 0 ? coachStep.highlightIndices : [],
            selectedSticker:
              model.tab === 'coach' && model.paintMode ? Option.some(PAINT_ORDER[model.paintPos] ?? 0) : Option.none(),
            onSelectSticker:
              model.tab === 'coach' && model.paintMode
                ? Option.some((index: number) => Message.PaintSelectSticker({ index }))
                : Option.none(),
            onDragStart: ({ x, y }) => Message.DragStart({ x, y }),
            onResetCamera: () => Message.SetCamera({ rotX: -26, rotY: -36 }),
          }),
          h.div.class('camera-bar').children(
            h.button
              .class('btn')
              .attr('type', 'button')
              .on('click', () => Message.SetCamera({ rotX: -26, rotY: -36 }))
              .children('Front'),
            h.button
              .class('btn')
              .attr('type', 'button')
              .on('click', () => Message.SetCamera({ rotX: -62, rotY: -25 }))
              .children('Top (Y)'),
            h.button
              .class('btn')
              .attr('type', 'button')
              .on('click', () => Message.SetCamera({ rotX: 48, rotY: -35 }))
              .children('Bottom (W)'),
            h.button
              .class('btn')
              .attr('type', 'button')
              .on('click', () => Message.SetCamera({ rotX: -24, rotY: 144 }))
              .children('Back'),
            h.button
              .class('btn btn--mono')
              .attr('type', 'button')
              .attr('aria-label', 'Rotate camera left')
              .on('click', () => Message.NudgeCamera({ dx: 0, dy: -30 }))
              .children('←'),
            h.button
              .class('btn btn--mono')
              .attr('type', 'button')
              .attr('aria-label', 'Rotate camera right')
              .on('click', () => Message.NudgeCamera({ dx: 0, dy: 30 }))
              .children('→'),
            h.button
              .class('btn')
              .attr('type', 'button')
              .on('click', () => Message.ToggleNet())
              .children(model.showNet ? 'Hide 2D Net' : '2D Net')
          ),
          Option.match(visual.activeMove, {
            onNone: () => h.p.class('muted').children('Use camera presets to peek at the bottom White layer anytime.'),
            onSome: (move) => h.p.class('muted').children(describeMove(move).hint),
          })
        ),

        Match.value(model.tab).pipe(
          Match.when('learn', () => {
            const nextMove = Option.fromNullishOr(activeLesson.moves[model.lessonCursor])
            const lessonIdx = Arr.findFirstIndex(LESSONS, (l) => l.id === activeLesson.id)
            const nextLesson = Option.flatMap(lessonIdx, (idx) => Option.fromNullishOr(LESSONS[idx + 1]))
            return h.section.class('card').children(
              h.div
                .class('how-bar')
                .children(
                  'Start here: hold your real 2×2 with White on bottom & Yellow on top. Press Play or Next Move to watch each turn on the 3D cube and copy it.'
                ),
              h.div.class('lesson-list').children(
                ...Arr.map(LESSONS, (lesson) => {
                  const done = Arr.contains(model.progress.completedLessons, lesson.id)
                  return h.button
                    .class(lesson.id === activeLesson.id ? 'lesson-item lesson-item--active' : 'lesson-item')
                    .attr('type', 'button')
                    .on('click', () => Message.SelectLesson({ lessonId: lesson.id }))
                    .children(
                      h.div
                        .class('lesson-item__meta')
                        .children(
                          h.span.children(`Lesson ${lesson.stepNumber}`),
                          h.span.children(done ? '✓ Done' : '')
                        ),
                      h.div.class('lesson-item__title').children(lesson.title)
                    )
                })
              ),
              h.h2.class('section-title').children(activeLesson.title),
              h.p.class('muted').children(activeLesson.goal),
              h.div.class('callout').children(activeLesson.keyRule),
              activeLesson.id === 'notation'
                ? h.div
                    .class('cheat-grid')
                    .children(
                      h.div.class('cheat-chip').children(h.strong.children('R'), 'Right face'),
                      h.div.class('cheat-chip').children(h.strong.children('U'), 'Top face'),
                      h.div.class('cheat-chip').children(h.strong.children('F'), 'Front face'),
                      h.div.class('cheat-chip').children(h.strong.children("'"), 'Counter-CW'),
                      h.div.class('cheat-chip').children(h.strong.children('2'), '180° turn')
                    )
                : undefined,
              h.div.class('step-card').children(
                Option.match(nextMove, {
                  onNone: () =>
                    h.span
                      .class('step-card__head')
                      .children('Sequence complete! Press Reset to replay or move to the next lesson.'),
                  onSome: (move) => {
                    const info = describeMove(move)
                    return h.div.children(
                      h.div
                        .class('step-card__head')
                        .children(
                          `Next move (${model.lessonCursor + 1} of ${activeLesson.moves.length}): ${info.move}`
                        ),
                      h.div.class('muted').children(info.hint)
                    )
                  },
                })
              ),
              h.div.children(
                h.div
                  .class('muted')
                  .style({ marginBottom: '6px' })
                  .children(`${activeLesson.algorithmName} — step through on the cube:`),
                h.div.class('seq-row').children(
                  ...Arr.map(activeLesson.moves, (move, index) => {
                    const cls =
                      index < model.lessonCursor
                        ? 'seq-pill seq-pill--done'
                        : index === model.lessonCursor
                          ? 'seq-pill seq-pill--current'
                          : 'seq-pill'
                    return h.span.class(cls).children(move)
                  })
                )
              ),
              h.div.class('row').children(
                h.button
                  .class('btn')
                  .attr('type', 'button')
                  .on('click', () => Message.LessonReset())
                  .children('Reset'),
                h.button
                  .class('btn')
                  .attr('type', 'button')
                  .prop('disabled', model.lessonCursor === 0)
                  .on('click', () => Message.LessonStepBack())
                  .children('Prev'),
                h.button
                  .class('btn btn--primary')
                  .attr('type', 'button')
                  .on('click', () => Message.LessonTogglePlay())
                  .children(model.lessonPlaying ? 'Pause' : 'Play'),
                h.button
                  .class('btn')
                  .attr('type', 'button')
                  .prop('disabled', model.lessonCursor >= activeLesson.moves.length)
                  .on('click', () => Message.LessonStepForward())
                  .children('Next Move'),
                h.button
                  .class(lessonCompleted ? 'btn btn--ok' : 'btn')
                  .attr('type', 'button')
                  .on('click', () => Message.MarkLessonDone({ lessonId: activeLesson.id }))
                  .children(lessonCompleted ? '✓ Completed' : 'Mark Complete'),
                Option.match(nextLesson, {
                  onNone: () =>
                    h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.SelectTab({ tab: 'coach' }))
                      .children('Try Guided Solve →'),
                  onSome: (next) =>
                    h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.SelectLesson({ lessonId: next.id }))
                      .children('Next Lesson →'),
                })
              )
            )
          }),

          Match.when('coach', () => {
            if (model.paintMode) {
              const targetIdx = PAINT_ORDER[model.paintPos] ?? 0
              const faceInfo = paintCameraForSticker(targetIdx)
              const counts = countColors(model.paintCube)
              const filledCount = Arr.filter(model.paintCube, (c) => c !== '_').length
              const fullState = toCubeState(model.paintCube)
              const validation = Option.match(fullState, {
                onNone: () => ({
                  valid: false as const,
                  reason: `${filledCount}/24 stickers entered — Face: ${faceInfo.label}`,
                }),
                onSome: validateCubeState,
              })
              return h.section.class('card').children(
                h.div
                  .class('how-bar')
                  .children(
                    'Rapid-fire entry: type W, Y, G, O, B, R (or tap a color below) for the pulsing sticker. The 3D cube rotates face-by-face and auto-fills the last color!'
                  ),
                h.div
                  .class('row')
                  .style({ justifyContent: 'space-between' })
                  .children(
                    h.h2.class('section-title').children(`Match My Real Cube · ${faceInfo.label}`),
                    h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.ClosePaintMode())
                      .children('Cancel')
                  ),
                h.div.class('paint-palette').children(
                  ...Arr.map(ALL_COLORS, (color) => {
                    const count = counts[color]
                    const full = count >= 4
                    return h.button
                      .class(full ? 'swatch-btn swatch-btn--full' : 'swatch-btn')
                      .attr('type', 'button')
                      .on('click', () => Message.PaintColorAtCursor({ color }))
                      .children(
                        h.span
                          .class('row')
                          .children(h.span.class(`swatch-dot sticker--${color}`), h.span.children(COLOR_NAMES[color])),
                        h.span
                          .class('swatch-meta')
                          .children(h.span.class('kbd').children(color), h.span.children(`${count}/4`))
                      )
                  })
                ),
                h.div
                  .class('callout')
                  .style({ borderLeftColor: validation.valid ? 'var(--ok)' : 'var(--accent)' })
                  .children(
                    validation.valid
                      ? '✓ Valid 2×2 cube! Click Solve My Cube (or press Enter) to walk through solving your exact cube.'
                      : validation.reason
                  ),
                h.div.class('row').children(
                  h.button
                    .class('btn btn--primary')
                    .attr('type', 'button')
                    .prop('disabled', !validation.valid)
                    .on('click', () => Message.PaintApplyToCoach())
                    .children('Solve My Cube →'),
                  h.button
                    .class('btn')
                    .attr('type', 'button')
                    .on('click', () => Message.PaintStepBack())
                    .children('Undo (⌫)'),
                  h.button
                    .class('btn')
                    .attr('type', 'button')
                    .on('click', () => Message.PaintResetBlank())
                    .children('Clear Blank'),
                  h.button
                    .class('btn')
                    .attr('type', 'button')
                    .on('click', () => Message.PaintLoadSolved())
                    .children('Start Solved')
                ),
                h.p
                  .class('muted')
                  .children(
                    'Tip: Hold Shift + color key to fill all 4 stickers of the current face, or tap any sticker on the 3D cube / 2D net to edit it.'
                  )
              )
            }
            const stageRank = Match.value(coachStep.stage).pipe(
              Match.when('white-layer', () => 0),
              Match.when('yellow-face', () => 1),
              Match.when('final-corners', () => 2),
              Match.when('solved', () => 3),
              Match.exhaustive
            )
            const stageClass = (idx: number) =>
              stageRank > idx
                ? 'stage-pill stage-pill--done'
                : stageRank === idx
                  ? 'stage-pill stage-pill--active'
                  : 'stage-pill'
            return h.section.class('card').children(
              h.div
                .class('how-bar')
                .children(
                  'Practice a full solve step-by-step: click Apply Next Move to watch one turn at a time, or tap the move buttons below.'
                ),
              h.div
                .class('stage-strip')
                .children(
                  h.div.class(stageClass(0)).children('1. White Layer'),
                  h.div.class(stageClass(1)).children('2. Yellow Face'),
                  h.div.class(stageClass(2)).children('3. Final Corners')
                ),
              h.div
                .class('row')
                .style({ justifyContent: 'space-between' })
                .children(
                  h.h2.class('section-title').children(coachStep.title),
                  h.div.class('row').children(
                    h.button
                      .class('btn btn--primary')
                      .attr('type', 'button')
                      .on('click', () => Message.OpenPaintMode())
                      .children('Match My Cube (M)'),
                    h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.ScrambleCoach())
                      .children('Scramble'),
                    h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.ResetCoachCube())
                      .children('Reset Solved')
                  )
                ),
              h.div
                .class('coach-teach-grid')
                .children(
                  h.div
                    .class('coach-insight')
                    .children(
                      h.div
                        .class('coach-card-head')
                        .children(
                          h.span.class('coach-kicker').children('What I see on your cube'),
                          h.span
                            .class('row')
                            .children(
                              coachStep.highlightIndices.length > 0 && model.coachCursor === 0
                                ? h.span.class('cue-legend').children(h.span.class('cue-dot'), 'Highlighted on 3D cube')
                                : undefined,
                              h.span.class('pattern-badge').children(coachStep.patternName)
                            )
                        ),
                      h.div.children(coachStep.whatISee)
                    ),
                  h.div
                    .class('coach-strategy')
                    .children(
                      h.div
                        .class('coach-card-head')
                        .children(
                          h.span.class('coach-kicker').children(`Why this works · ${coachStep.algorithmName}`),
                          h.span.class('protect-pill').children(`✓ ${coachStep.protects}`)
                        ),
                      h.div.children(coachStep.whyThisWorks)
                    )
                ),
              coachStep.moves.length > 0
                ? h.div.children(
                    h.div
                      .class('muted')
                      .style({ marginBottom: '6px' })
                      .children(
                        coachStep.setupMoveCount > 0
                          ? `Aim (${coachStep.setupMoveCount}) → ${coachStep.algorithmName}:`
                          : `${coachStep.algorithmName} sequence:`
                      ),
                    h.div.class('seq-row').children(
                      ...Arr.flatMap(coachStep.moves, (move, index) => {
                        const cls =
                          index < model.coachCursor
                            ? 'seq-pill seq-pill--done'
                            : index === model.coachCursor
                              ? 'seq-pill seq-pill--current'
                              : 'seq-pill'
                        const pill = h.span.class(cls).children(move)
                        return coachStep.setupMoveCount > 0 && index === coachStep.setupMoveCount
                          ? [h.span.class('seq-divider').children('→'), pill]
                          : [pill]
                      })
                    )
                  )
                : undefined,
              h.div.class('row').children(
                h.button
                  .class('btn')
                  .attr('type', 'button')
                  .prop('disabled', model.coachHistory.length === 0)
                  .on('click', () => Message.CoachUndoMove())
                  .children('Undo (,)'),
                !isCubeSolved(model.coachCube)
                  ? h.button
                      .class('btn btn--primary')
                      .attr('type', 'button')
                      .on('click', () => Message.CoachApplyNextMove())
                      .children('Apply Next Move (.)')
                  : undefined,
                !isCubeSolved(model.coachCube)
                  ? h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.CoachApplyFullStep())
                      .children('Apply Full Step')
                  : undefined
              ),
              h.div.children(
                h.div
                  .class('muted')
                  .style({ marginBottom: '6px' })
                  .children('Turn any face (or press R U F L D B; Shift + key or Shift + click to invert):'),
                h.div.class('move-pad').children(
                  ...Arr.map(FACE_GRID_MOVES, (move) =>
                    h.button
                      .class('btn btn--mono')
                      .attr('type', 'button')
                      .on('click', ({ shift }) => Message.ApplyManualMove({ move: shift ? invertMove(move) : move }))
                      .children(move)
                  )
                )
              )
            )
          }),

          Match.when('drills', () =>
            h.section.class('card').children(
              h.div
                .class('how-bar')
                .children(
                  'Build muscle memory: press R U F L D B (Shift for prime, tap twice for U2/R2), or press Space / . to step through and , to undo.'
                ),
              h.div.class('lesson-list').children(
                ...Arr.map(DRILLS, (drill) => {
                  const reps = model.progress.drillReps[drill.id]
                  return h.button
                    .class(drill.id === activeDrill.id ? 'lesson-item lesson-item--active' : 'lesson-item')
                    .attr('type', 'button')
                    .on('click', () => Message.SelectDrill({ drillId: drill.id }))
                    .children(
                      h.div
                        .class('lesson-item__meta')
                        .children(h.span.children(drill.category), h.span.children(`${reps}/${drill.targetReps} reps`)),
                      h.div.class('lesson-item__title').children(drill.name)
                    )
                })
              ),
              h.div
                .class('row')
                .style({ justifyContent: 'space-between' })
                .children(
                  h.h2.class('section-title').children(activeDrill.name),
                  h.button
                    .class('btn')
                    .attr('type', 'button')
                    .on('click', () => Message.ResetDrill())
                    .children('Reset Cube')
                ),
              h.p.class('muted').children(activeDrill.description),
              h.div.class('seq-row').children(
                ...Arr.map(activeDrill.moves, (move, index) => {
                  const cls =
                    index < model.drillCursor
                      ? 'seq-pill seq-pill--done'
                      : index === model.drillCursor
                        ? 'seq-pill seq-pill--current'
                        : 'seq-pill'
                  return h.span.class(cls).children(move)
                })
              ),
              model.drillMistake !== '' ? h.p.class('error-text').children(model.drillMistake) : undefined,
              model.drillJustCompleted
                ? h.div
                    .class('callout')
                    .style({ borderLeftColor: 'var(--ok)' })
                    .children('Clean rep! Keep going to build muscle memory.')
                : undefined,
              h.div.class('move-pad').children(
                ...Arr.map(FACE_GRID_MOVES, (move) =>
                  h.button
                    .class('btn btn--mono')
                    .attr('type', 'button')
                    .on('click', ({ shift }) => Message.DrillInputMove({ move: shift ? invertMove(move) : move }))
                    .children(move)
                )
              )
            )
          ),

          Match.when('timer', () => {
            const best = bestSolveMs(model.progress.solves)
            const mean = meanSolveMs(model.progress.solves)
            const ao5 = ao5Ms(model.progress.solves)
            return h.section.class('card').children(
              h.div
                .class('how-bar')
                .children(
                  '1. Scramble your real 2×2 using the moves below. 2. Check that it matches the 3D cube. 3. Press Space or Start Timer.'
                ),
              h.div
                .class('row')
                .style({ justifyContent: 'space-between' })
                .children(
                  h.h2.class('section-title').children('2×2 Practice Timer'),
                  h.button
                    .class('btn')
                    .attr('type', 'button')
                    .on('click', () => Message.TimerNewScramble())
                    .children('New Scramble')
                ),
              h.div
                .class('callout')
                .children(
                  h.div
                    .class('muted')
                    .style({ marginBottom: '4px' })
                    .children('Scramble your real 2×2 to match the 3D preview:'),
                  h.div
                    .style({ fontFamily: 'var(--mono)', fontSize: '1.05rem', fontWeight: '700' })
                    .children(formatMoves(model.timerScramble))
                ),
              h.div
                .class(model.timerRunning ? 'timer-display timer-display--running' : 'timer-display')
                .children(formatDurationMs(model.timerElapsedMs)),
              h.button
                .class(model.timerRunning ? 'btn btn--ok' : 'btn btn--primary')
                .attr('type', 'button')
                .style({ width: '100%', padding: '12px' })
                .on('click', () => Message.TimerToggle())
                .children(model.timerRunning ? 'Stop Timer (Space)' : 'Start Timer (Space)'),
              h.div
                .class('stats-grid')
                .children(
                  h.div
                    .class('stat-box')
                    .children(
                      h.div.class('stat-box__label').children('Best'),
                      h.div
                        .class('stat-box__val')
                        .children(Option.match(best, { onNone: () => '—', onSome: formatDurationMs }))
                    ),
                  h.div
                    .class('stat-box')
                    .children(
                      h.div.class('stat-box__label').children('Ao5'),
                      h.div
                        .class('stat-box__val')
                        .children(Option.match(ao5, { onNone: () => '—', onSome: formatDurationMs }))
                    ),
                  h.div
                    .class('stat-box')
                    .children(
                      h.div.class('stat-box__label').children('Mean'),
                      h.div
                        .class('stat-box__val')
                        .children(Option.match(mean, { onNone: () => '—', onSome: formatDurationMs }))
                    )
                ),
              model.progress.solves.length > 0
                ? h.div.class('solve-list').children(
                    ...Arr.map(model.progress.solves, (solve) =>
                      h.div.class('solve-row').children(
                        h.span.class('solve-row__time').children(formatDurationMs(solve.durationMs)),
                        h.span.class('solve-row__scramble').children(solve.scramble),
                        h.button
                          .class('btn')
                          .attr('type', 'button')
                          .on('click', () => Message.DeleteSolve({ solveId: solve.id }))
                          .children('×')
                      )
                    )
                  )
                : h.p.class('muted').children('No solves recorded yet. Press Space or Start Timer when ready.')
            )
          }),
          Match.exhaustive
        )
      )
    )
  },
})
