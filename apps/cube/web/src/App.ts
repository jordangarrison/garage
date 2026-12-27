import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import {
  ALL_COLORS,
  practiceForLesson,
  practiceCase,
  traceSequence,
  stickerLocation,
  ao5Ms,
  appendSolve,
  applyMove,
  applyMoves,
  AuthStatus,
  bestSolveMs,
  CoachStep,
  COLOR_NAMES,
  countColors,
  CubeState,
  defaultProgress,
  describeMove,
  DrillId,
  formatDurationMs,
  formatMoves,
  generateScrambleFromSeed,
  incrementDrillRep,
  invertMove,
  invertMoves,
  GuidedSolve,
  validGuidedSolve,
  isCubeSolved,
  LessonId,
  markLessonComplete,
  meanSolveMs,
  Move,
  moveDirection,
  moveFace,
  PaintColor,
  ProfileProgress,
  removeSolve,
  SOLVED_CUBE,
  PUZZLE_2X2,
  PUZZLE_3X3,
  PUZZLE_4X4,
  PUZZLE_5X5,
  moveDepth,
  PuzzleId,
  solvedCube,
  StickerColor,
  toCubeState,
} from '@garage/cube'
import type { AlgorithmDrill, Lesson, PuzzleSpec } from '@garage/cube'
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
  SolveBookmark,
  PuzzleProgress,
  SyncCompleteLesson,
  SyncDeleteSolve,
  SyncRecordDrillRep,
  SyncRecordSolve,
} from './api.js'
import { ScanCube } from './camera.js'
import { renderCube3D } from './components/Cube3D.js'
import { renderGuide } from './components/SequenceGuide.js'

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

const makePuzzle = (spec: PuzzleSpec) => {
  const cells = spec.size ** 2
  const solved = solvedCube(spec.size)
  const editable = (i: number) => cells % 2 === 0 || i % cells !== Math.floor(cells / 2)
  const order = Arr.filter(
    Arr.flatMap([0, 2, 1, 5, 4, 3], (face) => Arr.makeBy(cells, (i) => face * cells + i)),
    editable
  )
  const blank: ReadonlyArray<PaintColor> = Arr.map(solved, (color, i) => (editable(i) ? '_' : color))
  return {
    ...spec,
    cells,
    solved,
    order,
    blank,
    editable,
    scramble: (seed: number) =>
      generateScrambleFromSeed({ seed, length: spec.scrambleLength, pool: spec.scrambleMoves }),
  }
}
const puzzles = {
  '2x2': makePuzzle(PUZZLE_2X2),
  '3x3': makePuzzle(PUZZLE_3X3),
  '4x4': makePuzzle(PUZZLE_4X4),
  '5x5': makePuzzle(PUZZLE_5X5),
}
const puzzleFor = (model: Model) => puzzles[model.puzzleId]

interface PaintCamera {
  readonly rotX: number
  readonly rotY: number
  readonly label: string
}

const paintCameraForSticker = (index: number, cells: number): PaintCamera => {
  const face = Math.floor(index / cells)
  if (face === 0) {
    return { rotX: -66, rotY: 0, label: 'Top (U)' }
  }
  if (face === 1) {
    return { rotX: -14, rotY: -90, label: 'Right (R)' }
  }
  if (face === 2) {
    return { rotX: -14, rotY: 0, label: 'Front (F)' }
  }
  if (face === 3) {
    return { rotX: 66, rotY: 0, label: 'Bottom (D)' }
  }
  if (face === 4) {
    return { rotX: -14, rotY: 90, label: 'Left (L)' }
  }
  return { rotX: -14, rotY: 180, label: 'Back (B)' }
}

const nextUnpaintedPos = (
  stickers: ReadonlyArray<PaintColor>,
  afterPos: number,
  order: ReadonlyArray<number>
): number => {
  for (let offset = 1; offset <= order.length; offset++) {
    const pos = (afterPos + offset) % order.length
    const idx = order[pos]
    if (idx !== undefined && stickers[idx] === '_') {
      return pos
    }
  }
  return Math.min(order.length - 1, afterPos + 1)
}

const Message = UiSchema.TaggedEnum({
  SelectPuzzle: { puzzleId: PuzzleId },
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
  ToggleSequence: {},
  SelectLesson: { lessonId: LessonId },
  LessonStepForward: {},
  LessonStepBack: {},
  LessonReset: {},
  LessonTogglePlay: {},
  LessonPlayTick: {},
  MarkLessonDone: { lessonId: LessonId },
  ApplyManualMove: { move: Move },
  Bookmark: { save: Schema.Boolean, local: Schema.optionalKey(Schema.Boolean) },
  BookmarkResult: {
    puzzleId: PuzzleId,
    syncCode: Schema.String,
    solve: Schema.NullOr(GuidedSolve),
    notice: Schema.String,
  },
  ScrambleCoach: {},
  ResetCoachCube: {},
  CoachApplyNextMove: {},
  CoachUndoMove: {},
  CoachApplyFullStep: {},
  StartScan: {},
  ScanResult: { cube: PaintColor.pipe(Schema.Array, Schema.NullOr), puzzleId: PuzzleId },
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
  ChangeCase: {},
  ToggleRecall: {},
  TogglePrediction: {},
  GuessFace: { face: Schema.Int },
  ConfirmStep: {},
  CorrectPosition: {},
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
  SyncSessionLoaded: { auth: AuthStatus, progress: Schema.NullOr(PuzzleProgress) },
  SyncConnected: { auth: AuthStatus, progress: PuzzleProgress },
  SyncDisconnected: { auth: AuthStatus },
  ProgressSynced: { puzzleId: PuzzleId, progress: ProfileProgress },
  SyncFailed: { error: Schema.String },
})

const TurnAnimSchema = Schema.Struct({
  move: Move,
  beforeCube: CubeState,
  seq: Schema.Finite,
})

const Model = Schema.Struct({
  puzzleId: PuzzleId,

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
  sequenceOpen: Schema.Boolean,
  lessonId: LessonId,
  lessonCursor: Schema.Finite,
  lessonPlaying: Schema.Boolean,
  bookmarkNotice: Schema.String,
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
  variant: Schema.Int,
  recall: Schema.Boolean,
  predict: Schema.Boolean,
  guess: Schema.Int,
  checkpoint: Schema.NullOr(CoachStep),
  drillCursor: Schema.Finite,
  drillHalfPending: Schema.Boolean,
  drillLastMove: Schema.NullOr(Move),
  drillMistake: Schema.String,
  drillJustCompleted: Schema.Boolean,
  timerScramble: Schema.Array(Move),
  timerRunning: Schema.Boolean,
  timerElapsedMs: Schema.Finite,
  progress: PuzzleProgress,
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

const findLesson = (model: Model): Lesson =>
  Option.getOrElse(
    Arr.findFirst(puzzleFor(model).curriculum.lessons, (lesson) => lesson.id === model.lessonId),
    () => FALLBACK_LESSON
  )

const baseDrill = (model: Model): AlgorithmDrill =>
  Option.getOrElse(
    Arr.findFirst(puzzleFor(model).curriculum.drills, (drill) => drill.id === model.drillId),
    () => FALLBACK_DRILL
  )

const findDrill = (model: Model) => {
  const drill = baseDrill(model)
  return { ...drill, ...practiceCase({ size: puzzleFor(model).size, variant: model.variant, moves: drill.moves }) }
}
const startDrill = (model: Model, id: DrillId, variant = 0) => {
  const drill = findDrill({ ...model, drillId: id, variant })
  return {
    drillId: id,
    variant,
    drillCube: drill.start,
    drillCursor: 0,
    drillHalfPending: false,
    drillLastMove: null,
    drillMistake: '',
    drillJustCompleted: false,
    turnAnim: null,
    guess: -1,
  }
}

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

const matchProgressWrite = (puzzleId: PuzzleId) =>
  Command.match({
    onSuccess: (progress: ProfileProgress) => Message.ProgressSynced({ puzzleId, progress }),
    onFailure: ({ message: error }: { readonly message: string }) => Message.SyncFailed({ error }),
  })

const practice = (puzzleId: PuzzleId, seed: number) => {
  const puzzle = puzzles[puzzleId]
  const initialScramble = puzzle.scramble(seed)
  const initialCoachCube = applyMoves(puzzle.solved, initialScramble)
  return {
    puzzleId,
    rotX: -26,
    rotY: -36,
    dragging: false,
    dragLastX: 0,
    dragLastY: 0,
    turnSeq: 0,
    turnAnim: null,
    showNet: false,
    sequenceOpen: false,
    lessonId: puzzle.curriculum.lessons[0]?.id ?? 'notation',
    lessonCursor: 0,
    lessonPlaying: false,
    bookmarkNotice: '',
    coachCube: initialCoachCube,
    coachLastMove: null,
    coachHistory: [],
    coachStep: puzzle.coach.getStep(initialCoachCube),
    coachCursor: 0,
    paintMode: false,
    paintCube: puzzle.blank,
    paintPos: 0,
    scrambleSeed: seed + 1,
    drillId: puzzle.curriculum.drills[0]?.id ?? 'right-trigger',
    variant: 0,
    recall: false,
    predict: false,
    guess: -1,
    checkpoint: null,
    drillCube: practiceCase({ size: puzzle.size, moves: puzzle.curriculum.drills[0]?.moves ?? [], variant: 0 }).start,
    drillCursor: 0,
    drillHalfPending: false,
    drillLastMove: null,
    drillMistake: '',
    drillJustCompleted: false,
    timerScramble: initialScramble,
    timerRunning: false,
    timerElapsedMs: 0,
  }
}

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
    const theme = $.props.initialTheme ?? { preference: 'system', systemDark: false }
    const initialModel: Model = {
      ...practice('2x2', $.props.initialSeed),
      tab: 'learn',
      theme,
      progress: {
        '2x2': defaultProgress(),
        '3x3': defaultProgress(),
        '4x4': defaultProgress(),
        '5x5': defaultProgress(),
      },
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
          onSuccess: (result) => Message.SyncSessionLoaded(result),
          onFailure: () => Message.SyncFailed({ error: '' }),
        })
      )
    )
  },
  update: {
    SelectPuzzle: ($, { puzzleId }) =>
      puzzleId === $.model.puzzleId ? $.model : $.evolve(practice(puzzleId, $.model.scrambleSeed)),
    SelectTab: ($, { tab }) =>
      $.evolve({
        tab,
        sequenceOpen: false,
        guess: -1,
        bookmarkNotice: '',
        paintMode: false,
        lessonPlaying: false,
        timerRunning: false,
        turnAnim: null,
      }),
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
    ToggleSequence: ($) => $.evolve({ sequenceOpen: !$.model.sequenceOpen }),
    ToggleNet: ($) => $.evolve({ showNet: !$.model.showNet }),

    SelectLesson: ($, { lessonId }) =>
      $.evolve({ lessonId, guess: -1, lessonCursor: 0, lessonPlaying: false, turnAnim: null }),
    LessonStepForward: ($) => {
      const lesson = findLesson($.model)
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
      const lesson = findLesson($.model)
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
    LessonReset: ($) => $.evolve({ guess: -1, lessonCursor: 0, lessonPlaying: false, turnAnim: null }),
    LessonTogglePlay: ($) => {
      const lesson = findLesson($.model)
      const restart = $.model.lessonCursor >= lesson.moves.length
      return $.evolve({
        lessonPlaying: !$.model.lessonPlaying,
        lessonCursor: restart && !$.model.lessonPlaying ? 0 : $.model.lessonCursor,
      })
    },
    LessonPlayTick: ($) => {
      const lesson = findLesson($.model)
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
      const nextProgress = markLessonComplete(
        $.model.progress[$.model.puzzleId],
        lessonId,
        $.model.progress[$.model.puzzleId].updatedAtMs + 1
      )
      const next = $.evolve({ progress: { ...$.model.progress, [$.model.puzzleId]: nextProgress } })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(
        SyncCompleteLesson.make({ puzzleId: $.model.puzzleId, lessonId }).pipe(matchProgressWrite($.model.puzzleId))
      )
    },

    Bookmark: ($, { save, local }) => {
      const {
        auth,
        puzzleId,
        coachCube,
        coachHistory,
        coachStep,
        coachCursor,
        paintMode,
        paintCube,
        paintPos,
        rotX,
        rotY,
        showNet,
      } = $.model
      const cloud = auth.authenticated && local !== true
      const destination = cloud ? 'your sync profile' : 'this device'
      const solve = save
        ? {
            cube: coachCube,
            history: coachHistory,
            algorithm: coachStep.moves,
            cursor: coachCursor,
            painting: paintMode ? { stickers: paintCube, position: paintPos } : null,
            rotX,
            rotY,
            showNet,
          }
        : null
      const context = { puzzleId, syncCode: auth.syncCode }
      return $.evolve({ bookmarkNotice: save ? 'Saving…' : 'Loading…' }).run(
        SolveBookmark.make({ puzzleId, cloud, solve }).pipe(
          Command.match({
            onSuccess: (restored) =>
              Message.BookmarkResult({
                ...context,
                solve: restored,
                notice: save ? `Saved to ${destination}.` : `No saved solve for this size on ${destination}.`,
              }),
            onFailure: () =>
              Message.BookmarkResult({
                ...context,
                solve: null,
                notice: `Could not ${save ? 'save to' : 'load from'} ${destination}. Please try again.`,
              }),
          })
        )
      )
    },
    BookmarkResult: ($, { puzzleId, syncCode, solve, notice }) => {
      if (
        puzzleId !== $.model.puzzleId ||
        syncCode !== $.model.auth.syncCode ||
        $.model.tab !== 'coach' ||
        $.model.bookmarkNotice === ''
      ) {
        return $.model
      }
      if (solve === null) {
        return $.evolve({ bookmarkNotice: notice })
      }
      const puzzle = puzzleFor($.model)
      if (!validGuidedSolve({ puzzle, solve })) {
        return $.evolve({ bookmarkNotice: 'This saved position is invalid.' })
      }
      const { cube, history, algorithm, cursor, painting, rotX, rotY, showNet } = solve
      // Rebuild the explanation from the cube before the active algorithm began.
      const start = applyMoves(cube, invertMoves(Arr.take(algorithm, cursor)))
      const step = puzzle.coach.getStep(start)
      return $.evolve({
        bookmarkNotice: 'Restored. Check your cube before the next turn.',
        checkpoint: null,
        guess: -1,
        coachCube: cube,
        coachHistory: history,
        coachLastMove: Option.getOrNull(Arr.last(history)),
        coachCursor: cursor,
        coachStep: algorithm.length === 0 ? step : { ...step, moves: algorithm },
        paintMode: painting !== null,
        paintCube: painting?.stickers ?? puzzle.blank,
        paintPos: painting?.position ?? 0,
        rotX,
        rotY,
        showNet,
        turnAnim: null,
      })
    },
    ApplyManualMove: ($, { move }) => {
      const nextCube = applyMove($.model.coachCube, move)
      const seq = $.model.turnSeq + 1
      return $.evolve({
        bookmarkNotice: '',
        checkpoint: null,
        guess: -1,
        coachCube: nextCube,
        coachLastMove: move,
        coachHistory: [...$.model.coachHistory, move],
        coachStep: puzzleFor($.model).coach.getStep(nextCube),
        coachCursor: 0,
        turnSeq: seq,
        turnAnim: { move, beforeCube: $.model.coachCube, seq },
      })
    },
    ScrambleCoach: ($) => {
      const seed = $.model.scrambleSeed
      const moves = puzzleFor($.model).scramble(seed)
      const nextCube = applyMoves(puzzleFor($.model).solved, moves)
      return $.evolve({
        bookmarkNotice: '',
        checkpoint: null,
        guess: -1,
        coachCube: nextCube,
        coachLastMove: null,
        coachHistory: [],
        coachStep: puzzleFor($.model).coach.getStep(nextCube),
        coachCursor: 0,
        turnAnim: null,
        scrambleSeed: seed + 1,
      })
    },
    ResetCoachCube: ($) =>
      $.evolve({
        bookmarkNotice: '',
        checkpoint: null,
        guess: -1,
        coachCube: puzzleFor($.model).solved,
        coachLastMove: null,
        coachHistory: [],
        coachStep: puzzleFor($.model).coach.getStep(puzzleFor($.model).solved),
        coachCursor: 0,
        turnAnim: null,
      }),
    CoachApplyNextMove: ($) => {
      const step = $.model.coachStep
      const move = step.moves[$.model.coachCursor]
      if (move === undefined) {
        return $.evolve({ coachStep: puzzleFor($.model).coach.getStep($.model.coachCube), coachCursor: 0 })
      }
      const nextCube = applyMove($.model.coachCube, move)
      const nextCursor = $.model.coachCursor + 1
      const finishedStep = nextCursor >= step.moves.length
      const seq = $.model.turnSeq + 1
      return $.evolve({
        bookmarkNotice: '',
        checkpoint: finishedStep ? step : null,
        guess: finishedStep ? -1 : $.model.guess,
        coachCube: nextCube,
        coachLastMove: move,
        coachHistory: [...$.model.coachHistory, move],
        coachStep: finishedStep ? puzzleFor($.model).coach.getStep(nextCube) : step,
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
          bookmarkNotice: '',
          checkpoint: null,
          guess: -1,
          coachCube: nextCube,
          coachLastMove: inv,
          coachHistory: nextHistory,
          coachCursor: $.model.coachCursor - 1,
          turnSeq: seq,
          turnAnim: { move: inv, beforeCube: $.model.coachCube, seq },
        })
      }
      return $.evolve({
        bookmarkNotice: '',
        checkpoint: null,
        guess: -1,
        coachCube: nextCube,
        coachLastMove: inv,
        coachHistory: nextHistory,
        coachStep: puzzleFor($.model).coach.getStep(nextCube),
        coachCursor: 0,
        turnSeq: seq,
        turnAnim: { move: inv, beforeCube: $.model.coachCube, seq },
      })
    },
    CoachApplyFullStep: ($) => {
      const remaining = Arr.drop($.model.coachStep.moves, $.model.coachCursor)
      if (remaining.length === 0) {
        return $.evolve({ coachStep: puzzleFor($.model).coach.getStep($.model.coachCube), coachCursor: 0 })
      }
      const nextCube = applyMoves($.model.coachCube, remaining)
      const last = Option.getOrNull(Arr.last(remaining))
      return $.evolve({
        bookmarkNotice: '',
        checkpoint: $.model.coachStep,
        guess: -1,
        coachCube: nextCube,
        coachLastMove: last,
        coachHistory: [...$.model.coachHistory, ...remaining],
        coachStep: puzzleFor($.model).coach.getStep(nextCube),
        coachCursor: 0,
        turnAnim: null,
      })
    },
    StartScan: ($) => {
      const { puzzleId } = $.model
      return $.evolve({ bookmarkNotice: '' }).run(
        ScanCube.make({ size: puzzleFor($.model).size }).pipe(
          Command.map((cube) => Message.ScanResult({ cube, puzzleId }))
        )
      )
    },
    ScanResult: ($, { cube, puzzleId }) => {
      const puzzle = puzzleFor($.model)
      if (
        cube === null ||
        puzzleId !== $.model.puzzleId ||
        $.model.tab !== 'coach' ||
        cube.length !== 6 * puzzle.cells
      ) {
        return $.model
      }
      const paintPos = Option.getOrElse(
        Arr.findFirstIndex(puzzle.order, (i) => cube[i] === '_'),
        () => 0
      )
      const cam = paintCameraForSticker(puzzle.order[paintPos] ?? 0, puzzle.cells)
      return $.evolve({
        paintMode: true,
        paintCube: cube,
        paintPos,
        turnAnim: null,
        showNet: true,
        rotX: cam.rotX,
        rotY: cam.rotY,
        bookmarkNotice: 'Review all six faces. Tap any editable sticker to correct it before solving.',
      })
    },
    OpenPaintMode: ($) => {
      const { order, cells } = puzzleFor($.model)

      const cam = paintCameraForSticker(order[0] ?? 0, cells)
      return $.evolve({
        bookmarkNotice: '',
        tab: 'coach',
        paintMode: true,
        paintCube: puzzleFor($.model).blank,
        paintPos: 0,
        turnAnim: null,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    ClosePaintMode: ($) => $.evolve({ bookmarkNotice: '', paintMode: false, rotX: -26, rotY: -36 }),
    PaintSelectSticker: ($, { index }) => {
      const { order, cells } = puzzleFor($.model)

      if (!puzzleFor($.model).editable(index)) {
        return $.model
      }
      const pos = Option.getOrElse(
        Arr.findFirstIndex(order, (i) => i === index),
        () => $.model.paintPos
      )
      const cam = paintCameraForSticker(index, cells)
      return $.evolve({ bookmarkNotice: '', paintPos: pos, rotX: cam.rotX, rotY: cam.rotY })
    },
    PaintColorAtCursor: ($, { color }) => {
      const { order, cells } = puzzleFor($.model)

      const targetIdx = order[$.model.paintPos] ?? 0
      const updated = Arr.map($.model.paintCube, (c, i) => (i === targetIdx ? color : c))
      const withAutoFill = Option.getOrElse(puzzleFor($.model).validator.autoFill(updated), () => updated)
      const nextPos = nextUnpaintedPos(withAutoFill, $.model.paintPos, order)
      const cam = paintCameraForSticker(order[nextPos] ?? 0, cells)
      return $.evolve({
        bookmarkNotice: '',
        paintCube: withAutoFill,
        paintPos: nextPos,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    PaintFillCurrentFace: ($, { color }) => {
      const { order, cells } = puzzleFor($.model)

      const targetIdx = order[$.model.paintPos] ?? 0
      const faceStart = Math.floor(targetIdx / cells) * cells
      const updated = Arr.map($.model.paintCube, (c, i) =>
        i >= faceStart && i < faceStart + cells && puzzleFor($.model).editable(i) ? color : c
      )
      const withAutoFill = Option.getOrElse(puzzleFor($.model).validator.autoFill(updated), () => updated)
      const nextPos = nextUnpaintedPos(withAutoFill, $.model.paintPos, order)
      const cam = paintCameraForSticker(order[nextPos] ?? 0, cells)
      return $.evolve({
        bookmarkNotice: '',
        paintCube: withAutoFill,
        paintPos: nextPos,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    PaintStepBack: ($) => {
      const { order, cells } = puzzleFor($.model)

      const prevPos = Math.max(0, $.model.paintPos - 1)
      const prevIdx = order[prevPos] ?? 0
      const updated = Arr.map($.model.paintCube, (c, i) => (i === prevIdx ? ('_' as const) : c))
      const cam = paintCameraForSticker(prevIdx, cells)
      return $.evolve({ bookmarkNotice: '', paintCube: updated, paintPos: prevPos, rotX: cam.rotX, rotY: cam.rotY })
    },
    PaintResetBlank: ($) => {
      const { order, cells } = puzzleFor($.model)

      const cam = paintCameraForSticker(order[0] ?? 0, cells)
      return $.evolve({
        bookmarkNotice: '',
        paintCube: puzzleFor($.model).blank,
        paintPos: 0,
        rotX: cam.rotX,
        rotY: cam.rotY,
      })
    },
    PaintLoadSolved: ($) => $.evolve({ bookmarkNotice: '', paintCube: puzzleFor($.model).solved, paintPos: 0 }),
    PaintApplyToCoach: ($) => {
      const full = toCubeState($.model.paintCube)
      if (Option.isNone(full)) {
        return $.model
      }
      const check = puzzleFor($.model).validator.validate(full.value)
      if (!check.valid) {
        return $.model
      }
      return $.evolve({
        bookmarkNotice: '',
        checkpoint: null,
        guess: -1,
        coachCube: full.value,
        coachLastMove: null,
        coachHistory: [],
        coachStep: puzzleFor($.model).coach.getStep(full.value),
        coachCursor: 0,
        paintMode: false,
        turnAnim: null,
        rotX: -26,
        rotY: -36,
      })
    },

    ConfirmStep: ($) => $.evolve({ checkpoint: null }),
    CorrectPosition: ($) => {
      const puzzle = puzzleFor($.model)
      const cam = paintCameraForSticker(puzzle.order[0] ?? 0, puzzle.cells)
      return $.evolve({
        paintMode: true,
        paintCube: $.model.coachCube,
        paintPos: 0,
        showNet: true,
        bookmarkNotice: 'Compare the expected stickers with your cube. Tap a sticker to correct it.',
        rotX: cam.rotX,
        rotY: cam.rotY,
        turnAnim: null,
      })
    },
    TogglePrediction: ($) => $.evolve({ predict: !$.model.predict, guess: -1, lessonPlaying: false }),
    GuessFace: ($, { face }) => $.evolve({ guess: face }),
    ToggleRecall: ($) => $.evolve({ recall: !$.model.recall, drillMistake: '' }),
    ChangeCase: ($) => $.evolve(startDrill($.model, $.model.drillId, ($.model.variant + 1) % 4)),
    SelectDrill: ($, { drillId }) =>
      $.evolve({ ...startDrill($.model, drillId), tab: 'drills', lessonPlaying: false, paintMode: false }),
    ResetDrill: ($) => $.evolve(startDrill($.model, $.model.drillId, $.model.variant)),
    DrillStepNext: ($) => {
      if ($.model.recall) {
        return $.evolve({
          drillMistake: 'Use the move buttons or letter keys from memory. Show the sequence for a hint.',
        })
      }
      const drill = findDrill($.model)
      const expected = drill.moves[$.model.drillCursor]
      if (expected === undefined) {
        return $.model
      }
      const move = $.model.drillHalfPending ? ($.model.drillLastMove ?? moveFace(expected)) : expected
      const beforeCube = $.model.drillJustCompleted ? drill.start : $.model.drillCube
      const nextCube = applyMove(beforeCube, move)
      const nextCursor = $.model.drillCursor + 1
      const seq = $.model.turnSeq + 1
      const turnAnim = { move, beforeCube, seq }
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
      const nextProgress = incrementDrillRep(
        $.model.progress[$.model.puzzleId],
        drill.id,
        $.model.progress[$.model.puzzleId].updatedAtMs + 1
      )
      const next = $.evolve({
        drillCube: nextCube,
        drillCursor: 0,
        drillHalfPending: false,
        drillLastMove: move,
        drillMistake: '',
        drillJustCompleted: true,
        guess: -1,
        turnSeq: seq,
        turnAnim,
        progress: { ...$.model.progress, [$.model.puzzleId]: nextProgress },
      })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(
        SyncRecordDrillRep.make({ puzzleId: $.model.puzzleId, drillId: drill.id }).pipe(
          matchProgressWrite($.model.puzzleId)
        )
      )
    },
    DrillStepBack: ($) => {
      const drill = findDrill($.model)
      if ($.model.drillHalfPending) {
        const expected = drill.moves[$.model.drillCursor]
        if (expected === undefined) {
          return $.model
        }
        const inv = invertMove($.model.drillLastMove ?? moveFace(expected))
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
      const drill = findDrill($.model)
      const expected = drill.moves[$.model.drillCursor]
      if (expected === undefined) {
        return $.model
      }
      const isDoubleExpected = moveDirection(expected) === 'double'
      const isQuarterOnExpectedFace =
        isDoubleExpected &&
        moveDepth(expected) === 0 &&
        moveDepth(move) === 0 &&
        moveFace(move) === moveFace(expected) &&
        moveDirection(move) !== 'double'

      if (isQuarterOnExpectedFace && !$.model.drillHalfPending) {
        const beforeCube = $.model.drillJustCompleted ? drill.start : $.model.drillCube
        const nextCube = applyMove(beforeCube, move)
        const seq = $.model.turnSeq + 1
        return $.evolve({
          drillCube: nextCube,
          drillHalfPending: true,
          drillLastMove: move,
          drillMistake: '',
          drillJustCompleted: false,
          turnSeq: seq,
          turnAnim: { move, beforeCube, seq },
        })
      }

      const matches = $.model.drillHalfPending
        ? isQuarterOnExpectedFace && move === $.model.drillLastMove
        : expected === move
      if (!matches) {
        return $.evolve({
          drillMistake: $.model.recall
            ? 'Try another turn or show the sequence.'
            : $.model.drillHalfPending
              ? `Press ${$.model.drillLastMove} one more time to finish ${expected}`
              : `Expected ${expected}, got ${move}`,
        })
      }

      const beforeCube = $.model.drillJustCompleted ? drill.start : $.model.drillCube
      const nextCube = applyMove(beforeCube, move)
      const nextCursor = $.model.drillCursor + 1
      const seq = $.model.turnSeq + 1
      const turnAnim = { move, beforeCube, seq }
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
      const nextProgress = incrementDrillRep(
        $.model.progress[$.model.puzzleId],
        drill.id,
        $.model.progress[$.model.puzzleId].updatedAtMs + 1
      )
      const next = $.evolve({
        drillCube: nextCube,
        drillCursor: 0,
        drillHalfPending: false,
        drillLastMove: move,
        drillMistake: '',
        drillJustCompleted: true,
        guess: -1,
        turnSeq: seq,
        turnAnim,
        progress: { ...$.model.progress, [$.model.puzzleId]: nextProgress },
      })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(
        SyncRecordDrillRep.make({ puzzleId: $.model.puzzleId, drillId: drill.id }).pipe(
          matchProgressWrite($.model.puzzleId)
        )
      )
    },

    TimerNewScramble: ($) => {
      const seed = $.model.scrambleSeed
      return $.evolve({
        timerScramble: puzzleFor($.model).scramble(seed),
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
      const nextScramble = puzzleFor($.model).scramble(seed)
      const solveId = `local-${seed}-${durationMs}`
      const nextProgress = appendSolve(
        $.model.progress[$.model.puzzleId],
        { id: solveId, scramble, durationMs, createdAtMs: seed, dnf: false },
        seed
      )
      const next = $.evolve({
        timerRunning: false,
        timerScramble: nextScramble,
        scrambleSeed: seed + 1,
        progress: { ...$.model.progress, [$.model.puzzleId]: nextProgress },
      })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(
        SyncRecordSolve.make({ puzzleId: $.model.puzzleId, scramble, durationMs, dnf: false }).pipe(
          matchProgressWrite($.model.puzzleId)
        )
      )
    },
    TimerTick: ($) => ($.model.timerRunning ? $.evolve({ timerElapsedMs: $.model.timerElapsedMs + 50 }) : $.model),
    DeleteSolve: ($, { solveId }) => {
      const nextProgress = removeSolve(
        $.model.progress[$.model.puzzleId],
        solveId,
        $.model.progress[$.model.puzzleId].updatedAtMs + 1
      )
      const next = $.evolve({ progress: { ...$.model.progress, [$.model.puzzleId]: nextProgress } })
      if (!$.model.auth.authenticated) {
        return next
      }
      return next.run(
        SyncDeleteSolve.make({ puzzleId: $.model.puzzleId, solveId }).pipe(matchProgressWrite($.model.puzzleId))
      )
    },

    ToggleSyncPanel: ($) => $.evolve({ syncPanelOpen: !$.model.syncPanelOpen, syncError: '' }),
    ToggleShortcutsPanel: ($) => $.evolve({ shortcutsOpen: !$.model.shortcutsOpen }),
    StepLessonBy: ($, { delta }) => {
      const { lessons } = puzzleFor($.model).curriculum
      const idx = Option.getOrElse(
        Arr.findFirstIndex(lessons, (l) => l.id === $.model.lessonId),
        () => 0
      )
      const next = lessons[(idx + delta + lessons.length) % lessons.length]
      return next !== undefined
        ? $.evolve({ lessonId: next.id, guess: -1, lessonCursor: 0, lessonPlaying: false, turnAnim: null })
        : $.model
    },
    StepDrillBy: ($, { delta }) => {
      const { drills } = puzzleFor($.model).curriculum
      const idx = Option.getOrElse(
        Arr.findFirstIndex(drills, (d) => d.id === $.model.drillId),
        () => 0
      )
      const next = drills[(idx + delta + drills.length) % drills.length]
      return next === undefined ? $.model : $.evolve(startDrill($.model, next.id))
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
            onSuccess: (result) => Message.SyncConnected(result),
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
        bookmarkNotice: '',
        progress: progress ?? $.model.progress,
        syncCodeInput: auth.authenticated ? auth.syncCode : $.model.syncCodeInput,
      }),
    SyncConnected: ($, { auth, progress }) =>
      $.evolve({
        auth,
        bookmarkNotice: '',
        progress,
        syncBusy: false,
        syncError: '',
        syncPanelOpen: false,
        syncPinInput: '',
      }),
    SyncDisconnected: ($, { auth }) =>
      $.evolve({
        auth,
        bookmarkNotice: '',
        syncBusy: false,
        syncError: '',
        syncPinInput: '',
      }),
    ProgressSynced: ($, { puzzleId, progress }) =>
      $.evolve({ progress: { ...$.model.progress, [puzzleId]: progress }, syncError: '' }),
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
    const progress = model.progress[model.puzzleId]
    const puzzle = puzzleFor(model)
    const {
      cells,
      order,
      coach: { stages },
      curriculum: { lessons, drills },
    } = puzzle
    const size = `${puzzle.size}×${puzzle.size}`
    const movePad =
      puzzle.size > 3
        ? [...FACE_GRID_MOVES, ...Arr.filter(puzzle.allowedMoves, (m) => moveDepth(m) > 0)]
        : FACE_GRID_MOVES
    const activeLesson = findLesson(model)
    const activeDrill = findDrill(model)

    const lessonCube =
      model.tab === 'learn'
        ? applyMoves(activeLesson.demoStart, Arr.take(activeLesson.moves, model.lessonCursor))
        : activeLesson.demoStart
    const visual = Match.value(model.tab).pipe(
      Match.when('learn', () => ({
        cube: lessonCube,
        activeMove: Option.fromNullishOr(activeLesson.moves[model.lessonCursor]),
      })),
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
          activeMove: nextMove,
        }
      }),
      Match.when('drills', () => ({
        cube: model.drillCube,
        activeMove:
          model.recall || model.drillJustCompleted
            ? Option.none<Move>()
            : Option.fromNullishOr(activeDrill.moves[model.drillCursor]),
      })),
      Match.when('timer', () => ({
        cube: applyMoves(puzzle.solved, model.timerScramble),
        activeMove: Option.none<Move>(),
      })),
      Match.exhaustive
    )

    const { coachStep } = model
    const last =
      model.tab === 'coach' && model.checkpoint !== null && !model.paintMode
        ? traceSequence({
            cube: model.coachCube,
            moves: model.checkpoint.moves,
            cursor: model.checkpoint.moves.length,
            topic: model.checkpoint.stage,
            highlights: model.checkpoint.highlightIndices,
          })
        : undefined
    const sequence =
      model.tab === 'learn'
        ? {
            name: activeLesson.algorithmName,
            setupCount: 0,
            cube: lessonCube,
            moves: activeLesson.moves,
            cursor: model.lessonCursor,
            topic: activeLesson.id,
            setup: false,
          }
        : model.tab === 'coach' && !model.paintMode
          ? {
              name: coachStep.algorithmName,
              setupCount: coachStep.setupMoveCount,
              cube: model.coachCube,
              moves: coachStep.moves,
              cursor: model.coachCursor,
              topic: coachStep.stage,
              setup: model.coachCursor < coachStep.setupMoveCount,
              highlights: coachStep.highlightIndices,
            }
          : model.tab === 'drills'
            ? {
                name: activeDrill.name,
                setupCount: model.variant === 0 ? 0 : 1,
                cube: model.drillCube,
                moves: activeDrill.moves,
                cursor: model.drillJustCompleted ? activeDrill.moves.length : model.drillCursor,
                topic: activeDrill.id,
                setup: model.variant !== 0 && model.drillCursor === 0,
              }
            : undefined
    const trace =
      sequence === undefined || sequence.moves.length === 0 || (model.tab === 'drills' && model.drillHalfPending)
        ? undefined
        : traceSequence(sequence)
    const progression =
      sequence !== undefined && sequence.moves.length > 0 && !(model.tab === 'drills' && model.recall)
        ? sequence
        : undefined
    const guide =
      trace === undefined || sequence === undefined
        ? undefined
        : renderGuide({
            h,
            trace,
            cube: sequence.cube,
            remaining: Arr.drop(sequence.moves, sequence.cursor),
            setup: sequence.setup,
            predict: model.predict,
            guess: model.guess,
            onGuess: (face) => Message.GuessFace({ face }),
            onToggle: () => Message.TogglePrediction(),
            recall: model.tab === 'drills' && model.recall,
          })
    const workspace = h.main.class('workspace').attr('data-mode', model.paintMode ? 'paint' : model.tab)
    const lessonCompleted = Arr.contains(progress.completedLessons, activeLesson.id)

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
            h.h1.class('brand-title').children('Cube Coach'),
            h.div.class('brand-sub').children(puzzle.label)
          )
        ),
        h.div
          .class('size-picker')
          .attr('role', 'group')
          .attr('aria-label', 'Cube size')
          .children(
            ...Arr.map([PUZZLE_2X2, PUZZLE_3X3, PUZZLE_4X4, PUZZLE_5X5], (spec) =>
              h.button
                .attr('type', 'button')
                .class('size-option')
                .attr('aria-pressed', spec.id === model.puzzleId ? 'true' : 'false')
                .on('click', () => Message.SelectPuzzle({ puzzleId: spec.id }))
                .children(`${spec.size}×${spec.size}`)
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
                  'Use the same sync code on another phone or laptop to resume saved solves, lessons, drill reps, and solve times.'
                )
            )
        : undefined,

      workspace.children(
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
              trace === undefined
                ? []
                : [
                    trace.current,
                    ...(model.tab === 'coach' && model.coachCursor === 0 ? coachStep.highlightIndices : []),
                  ],
            selectedSticker:
              model.tab === 'coach' && model.paintMode ? Option.some(order[model.paintPos] ?? 0) : Option.none(),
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
          h.div.class('turn-hint').children(
            progression === undefined
              ? undefined
              : h.button
                  .class('progression-toggle')
                  .attr('type', 'button')
                  .attr('aria-expanded', String(model.sequenceOpen))
                  .attr('aria-label', `${model.sequenceOpen ? 'Hide' : 'Show'} moves for ${progression.name}`)
                  .on('click', () => Message.ToggleSequence())
                  .children(
                    h.strong.children(Str.replace(/ \(.*\)$/, '')(progression.name)),
                    h.span.children(
                      progression.cursor === progression.moves.length
                        ? 'Complete'
                        : `Move ${progression.cursor + 1} of ${progression.moves.length}`
                    )
                  ),
            progression !== undefined && model.sequenceOpen
              ? h.div
                  .class('progression-moves')
                  .attr('aria-label', progression.name)
                  .attr('role', 'group')
                  .children(
                    ...Arr.flatMap(progression.moves, (move, i) => {
                      const pill = h.span
                        .class(
                          i < progression.cursor
                            ? 'turn-done'
                            : i === progression.cursor
                              ? 'turn-current'
                              : 'turn-later'
                        )
                        .attr('aria-current', i === progression.cursor ? 'step' : 'false')
                        .children(move)
                      return progression.setupCount > 0 && i === progression.setupCount
                        ? [h.span.class('turn-divider').attr('aria-label', 'End of setup').children('→'), pill]
                        : [pill]
                    })
                  )
              : undefined,
            Option.match(visual.activeMove, {
              onNone: () =>
                h.p
                  .class('muted')
                  .children(
                    model.tab === 'drills' && model.recall
                      ? 'Recall the sequence. Tap a move below.'
                      : model.tab === 'learn' || model.tab === 'drills'
                        ? 'Sequence complete. Check your cube against the finish.'
                        : model.tab === 'coach' && !model.paintMode
                          ? 'Check all six faces against your cube.'
                          : 'Use camera presets to peek at the bottom White layer anytime.'
                  ),
              onSome: (move) => h.p.class('muted').children(describeMove(move).hint),
            })
          )
        ),

        Match.value(model.tab).pipe(
          Match.when('learn', () => {
            const nextMove = Option.fromNullishOr(activeLesson.moves[model.lessonCursor])
            const lessonIdx = Arr.findFirstIndex(lessons, (l) => l.id === activeLesson.id)
            const nextLesson = Option.flatMap(lessonIdx, (idx) => Option.fromNullishOr(lessons[idx + 1]))
            return h.section.class('card').children(
              h.div
                .class('how-bar')
                .children(
                  `Start here: hold your real ${size} with white down, yellow up and green in front. Press Play or Next Move to watch each turn on the 3D cube and copy it.`
                ),
              h.div.class('lesson-list').children(
                ...Arr.map(lessons, (lesson) => {
                  const done = Arr.contains(progress.completedLessons, lesson.id)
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
              guide,
              h.button
                .class('btn')
                .attr('type', 'button')
                .on('click', () => Message.SelectDrill({ drillId: practiceForLesson(activeLesson.id) }))
                .children('Practice this skill'),
              activeLesson.id === 'notation' || activeLesson.id === 'white-cross' || activeLesson.id === 'parity'
                ? h.div
                    .class('cheat-grid')
                    .children(
                      h.div.class('cheat-chip').children(h.strong.children('R'), 'Right face'),
                      h.div.class('cheat-chip').children(h.strong.children('U'), 'Top face'),
                      h.div.class('cheat-chip').children(h.strong.children('F'), 'Front face'),
                      h.div.class('cheat-chip').children(h.strong.children("'"), 'Counter-CW'),
                      h.div.class('cheat-chip').children(h.strong.children('R2'), 'Right half turn'),
                      puzzle.size >= 4
                        ? h.div.class('cheat-chip').children(h.strong.children('2R'), 'Second layer only')
                        : undefined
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
              h.div.class('row lesson-controls').children(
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
            const scanButton = h.button
              .class('btn btn--primary')
              .attr('type', 'button')
              .on('click', () => Message.StartScan())
              .children('Scan My Cube')
            const bookmarks = h.div.class('row').children(
              h.button
                .class('btn')
                .attr('type', 'button')
                .prop('disabled', h.isRunning(SolveBookmark))
                .on('click', () => Message.Bookmark({ save: true }))
                .children('Save my place'),
              h.button
                .class('btn')
                .attr('type', 'button')
                .prop('disabled', h.isRunning(SolveBookmark))
                .on('click', () => Message.Bookmark({ save: false }))
                .children('Resume saved solve'),
              model.auth.authenticated
                ? h.button
                    .class('btn')
                    .attr('type', 'button')
                    .prop('disabled', h.isRunning(SolveBookmark))
                    .on('click', () => Message.Bookmark({ save: false, local: true }))
                    .children('Load device save')
                : undefined,
              h.span
                .class('muted')
                .attr('role', 'status')
                .children(
                  model.bookmarkNotice ||
                    (model.auth.authenticated
                      ? `One ${size} save on your sync profile.`
                      : 'Saves on this device. Connect a sync profile to save across devices.')
                )
            )
            if (model.paintMode) {
              const targetIdx = order[model.paintPos] ?? 0
              const faceInfo = paintCameraForSticker(targetIdx, cells)
              const counts = countColors(model.paintCube)
              const filledCount = Arr.filter(model.paintCube, (c) => c !== '_').length
              const fullState = toCubeState(model.paintCube)
              const validation = Option.match(fullState, {
                onNone: () => ({
                  valid: false as const,
                  reason: `${filledCount}/${model.paintCube.length} stickers entered — Face: ${faceInfo.label}`,
                }),
                onSome: puzzle.validator.validate,
              })
              return h.section.class('card').children(
                h.div
                  .class('how-bar')
                  .children(
                    puzzle.size === 4
                      ? 'Keep one orientation throughout. Choose any top and front. Enter each face row by row as shown.'
                      : puzzle.size % 2 === 1
                        ? 'Hold yellow up and green toward you. Centers are fixed. Enter each pulsing sticker with a color button or key.'
                        : 'Rapid-fire entry: type W, Y, G, O, B, R (or tap a color below) for the pulsing sticker. The 3D cube rotates face-by-face and auto-fills the last color!'
                  ),
                h.div
                  .class('row')
                  .style({ justifyContent: 'space-between' })
                  .children(
                    scanButton,
                    h.h2.class('section-title').children(`Match My Real Cube · ${faceInfo.label}`),
                    h.button
                      .class('btn')
                      .attr('type', 'button')
                      .on('click', () => Message.ClosePaintMode())
                      .children('Cancel')
                  ),
                puzzle.size >= 4
                  ? h.p
                      .class('muted')
                      .children(
                        `Read left to right. The top of this grid touches the ${['back', 'top', 'top', 'front', 'top', 'top'][Math.floor(targetIdx / cells)]} face.`
                      )
                  : undefined,
                puzzle.size >= 4
                  ? h.div
                      .class('paint-face')
                      .style({ '--cube-n': String(puzzle.size) })
                      .children(
                        ...Arr.makeBy(cells, (offset) => {
                          const i = Math.floor(targetIdx / cells) * cells + offset
                          const color = model.paintCube[i] ?? '_'
                          return h.button
                            .attr('type', 'button')
                            .attr(
                              'aria-label',
                              `Row ${Math.floor(offset / puzzle.size) + 1}, column ${(offset % puzzle.size) + 1}, ${color === '_' ? 'empty' : COLOR_NAMES[color]}`
                            )
                            .class(`paint-cell sticker--${color}${i === targetIdx ? ' paint-cell--cursor' : ''}`)
                            .prop('disabled', !puzzle.editable(i))
                            .on('click', () => Message.PaintSelectSticker({ index: i }))
                            .children(color === '_' ? '' : color)
                        })
                      )
                  : undefined,
                bookmarks,
                h.div.class('paint-palette').children(
                  ...Arr.map(ALL_COLORS, (color) => {
                    const count = counts[color]
                    const full = count >= cells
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
                          .children(h.span.class('kbd').children(color), h.span.children(`${count}/${cells}`))
                      )
                  })
                ),
                h.div
                  .class('callout')
                  .style({ borderLeftColor: validation.valid ? 'var(--ok)' : 'var(--accent)' })
                  .children(
                    validation.valid
                      ? `✓ Valid ${size} cube! Click Solve My Cube (or press Enter) to walk through solving your exact cube.`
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
                    'Tip: Hold Shift + color key to fill the editable stickers of the current face, or tap any sticker on the 3D cube / 2D net to edit it.'
                  )
              )
            }
            const stageRank = Option.getOrElse(
              Arr.findFirstIndex(stages, (s) => s.id === coachStep.stage),
              () => stages.length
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
                  puzzle.size >= 4
                    ? 'Keep the cube facing the same way. 2R turns only the second layer from the right. R2 turns the outer right face twice. Tap Apply Next Move and copy each turn.'
                    : 'Practice a full solve step-by-step: click Apply Next Move to watch one turn at a time, or tap the move buttons below.'
                ),
              h.div
                .class('stage-strip')
                .children(...Arr.map(stages, (stage, i) => h.div.class(stageClass(i)).children(stage.label))),
              h.div
                .class('row')
                .style({ justifyContent: 'space-between' })
                .children(
                  h.h2.class('section-title').children(coachStep.title),
                  h.div.class('row coach-actions').children(
                    scanButton,
                    h.button
                      .class('btn')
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
              bookmarks,
              model.checkpoint !== null && last !== undefined
                ? h.div.class('callout').children(
                    h.strong.children(`Check your cube · ${model.checkpoint.algorithmName}`),
                    h.p.children(
                      `Look for ${COLOR_NAMES[last.color]} on ${stickerLocation({ index: last.destination, size: puzzle.size }).label}. ${last.checkpoint}`
                    ),
                    h.div.class('row').children(
                      h.button
                        .class('btn')
                        .attr('type', 'button')
                        .on('click', () => Message.ConfirmStep())
                        .children('Mine matches'),
                      h.button
                        .class('btn')
                        .attr('type', 'button')
                        .on('click', () => Message.CorrectPosition())
                        .children('Mine looks different')
                    )
                  )
                : undefined,
              guide,
              h.div
                .class('coach-teach-grid')
                .children(
                  h.div
                    .class('coach-insight')
                    .children(
                      h.div
                        .class('coach-card-head')
                        .children(
                          h.span.class('coach-kicker').children('What to look for'),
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
              h.div.class('row turn-controls').children(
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
                  .children(
                    puzzle.size >= 4
                      ? 'Outer turns first, then inner slices. Tap a move to change the cube.'
                      : 'Turn any face (or press R U F L D B; Shift + key or Shift + click to invert):'
                  ),
                h.div.class('move-pad').children(
                  ...Arr.map(movePad, (move) =>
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
                ...Arr.map(drills, (drill) => {
                  const reps = progress.drillReps[drill.id] ?? 0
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
              !model.recall && model.drillCursor === 0 && !model.drillHalfPending
                ? h.p
                    .class('muted')
                    .children(
                      'To set up a real cube, start solved and turn ',
                      h.strong.children(formatMoves(invertMoves(activeDrill.moves))),
                      '.'
                    )
                : undefined,
              h.div.class('row').children(
                h.strong.children(`Case ${model.variant + 1} of 4`),
                h.button
                  .class('btn')
                  .attr('type', 'button')
                  .on('click', () => Message.ChangeCase())
                  .children('Next case'),
                h.button
                  .class('btn')
                  .attr('type', 'button')
                  .on('click', () => Message.ToggleRecall())
                  .children(model.recall ? 'Show sequence' : 'Try from memory')
              ),
              model.variant !== 0
                ? h.p
                    .class('muted')
                    .children('One setup turn brings the pattern back to the starting position for this drill.')
                : undefined,
              model.drillHalfPending
                ? h.p
                    .class('callout')
                    .children('Complete the half turn with another quarter turn in the same direction.')
                : guide,
              model.recall
                ? h.p
                    .class('muted')
                    .children(
                      `From memory · ${model.drillJustCompleted ? activeDrill.moves.length : model.drillCursor} of ${activeDrill.moves.length} turns`
                    )
                : h.div.class('seq-row').children(
                    ...Arr.map(activeDrill.moves, (move, index) => {
                      const cls =
                        model.drillJustCompleted || index < model.drillCursor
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
                    .children('Sequence complete. Compare the finish, then repeat or try the next case.')
                : undefined,
              h.div.class('move-pad').children(
                ...Arr.map(movePad, (move) =>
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
            const best = bestSolveMs(progress.solves)
            const mean = meanSolveMs(progress.solves)
            const ao5 = ao5Ms(progress.solves)
            return h.section.class('card').children(
              h.div
                .class('how-bar')
                .children(
                  `1. Scramble your real ${size} using the moves below. 2. Check that it matches the 3D cube. 3. Press Space or Start Timer.`
                ),
              h.div
                .class('row')
                .style({ justifyContent: 'space-between' })
                .children(
                  h.h2.class('section-title').children(`${size} Practice Timer`),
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
                    .children(`Scramble your real ${size} to match the 3D preview:`),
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
              progress.solves.length > 0
                ? h.div.class('solve-list').children(
                    ...Arr.map(progress.solves, (solve) =>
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
