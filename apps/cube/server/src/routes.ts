import {
  appendSolve,
  CubeAuthError,
  CubeRpcGroup,
  CubeSyncError,
  PUZZLES,
  validGuidedSolve,
  defaultProgress,
  incrementDrillRep,
  markLessonComplete,
  removeSolve,
} from '@garage/cube'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Option from 'effect/Option'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import {
  clearSessionCookie,
  formatSessionCookie,
  hashPin,
  normalizeSyncCode,
  SESSION_COOKIE_NAME,
  signSession,
  verifyPinHash,
  verifySession,
} from './auth.js'
import { CubeProfileStore } from './store.js'

const ConnectBody = Schema.Struct({
  syncCode: Schema.String,
  pin: Schema.optional(Schema.String),
})

const jsonResponse = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status })

const isSecureRequest = (request: HttpServerRequest.HttpServerRequest): boolean =>
  request.headers['x-forwarded-proto'] === 'https'

const sessionSyncCodeFromRequest = Effect.fn('cube.routes.sessionFromRequest')(function* (
  request: HttpServerRequest.HttpServerRequest,
  secret: string
) {
  const cookie = request.cookies[SESSION_COOKIE_NAME]
  if (cookie === undefined || cookie === '') {
    return Option.none<string>()
  }
  return yield* verifySession(cookie, secret)
})

// oxlint-disable-next-line react-hooks/rules-of-hooks -- HttpRouter.use registers HTTP routes.
export const CubeRoutes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const store = yield* CubeProfileStore

    yield* router.add('GET', '/api/health', Effect.succeed(jsonResponse({ ok: true })))

    yield* router.add('GET', '/api/auth/status', (request) =>
      Effect.gen(function* () {
        const session = yield* sessionSyncCodeFromRequest(request, store.sessionSecret)
        const pinHash = yield* store.getPinHash
        const authenticated = Option.isSome(session) && session.value === store.syncCode
        return jsonResponse({
          syncCode: authenticated ? store.syncCode : '',
          authenticated,
          hasPin: Option.isSome(pinHash),
        })
      })
    )

    yield* router.add('POST', '/api/auth/connect', (request) =>
      Effect.gen(function* () {
        const parsed = yield* HttpServerRequest.schemaBodyJson(ConnectBody).pipe(Effect.option)
        if (Option.isNone(parsed)) {
          return jsonResponse({ error: 'Invalid request body' }, 400)
        }
        const normalized = normalizeSyncCode(parsed.value.syncCode)
        if (Option.isNone(normalized)) {
          return jsonResponse({ error: 'Sync code must be 3-32 lowercase letters, numbers, or dashes.' }, 400)
        }
        if (normalized.value !== store.syncCode) {
          return jsonResponse({ error: 'Profile routing mismatch' }, 400)
        }

        const existingPin = yield* store.getPinHash
        const candidatePin = Str.trim(parsed.value.pin ?? '')

        if (Option.isSome(existingPin)) {
          if (candidatePin === '') {
            return jsonResponse({ error: 'PIN required for this sync profile', pinRequired: true }, 401)
          }
          const valid = yield* verifyPinHash(candidatePin, store.syncCode, existingPin.value).pipe(
            Effect.tapError((error) => Effect.logDebug('PIN verification failed', { error })),
            Effect.orElseSucceed(() => false)
          )
          if (!valid) {
            return jsonResponse({ error: 'Incorrect PIN', pinRequired: true }, 401)
          }
        } else if (candidatePin !== '') {
          if (candidatePin.length < 4) {
            return jsonResponse({ error: 'PIN must be at least 4 characters.' }, 400)
          }
          const hashed = yield* hashPin(candidatePin, store.syncCode).pipe(Effect.option)
          if (Option.isSome(hashed)) {
            yield* store.setPinHash(hashed.value)
          }
        }

        const signed = yield* signSession(store.syncCode, store.sessionSecret).pipe(Effect.option)
        if (Option.isNone(signed)) {
          return jsonResponse({ error: 'Could not create session' }, 500)
        }
        const finalPin = yield* store.getPinHash
        const cookie = formatSessionCookie({ signedValue: signed.value, secure: isSecureRequest(request) })
        return HttpServerResponse.setHeader(
          jsonResponse({
            syncCode: store.syncCode,
            authenticated: true,
            hasPin: Option.isSome(finalPin),
          }),
          'set-cookie',
          cookie
        )
      })
    )

    yield* router.add('POST', '/api/auth/logout', (request) =>
      Effect.succeed(
        HttpServerResponse.setHeader(
          jsonResponse({ syncCode: '', authenticated: false, hasPin: false }),
          'set-cookie',
          clearSessionCookie(isSecureRequest(request))
        )
      )
    )

    yield* router.add('POST', '/api/rpc', (request) =>
      Effect.gen(function* () {
        const session = yield* sessionSyncCodeFromRequest(request, store.sessionSecret)
        const authorized = Option.isSome(session) && session.value === store.syncCode

        const requireAuth = <A>(effect: Effect.Effect<A>): Effect.Effect<A, CubeAuthError> =>
          authorized ? effect : Effect.fail(CubeAuthError.make({ reason: 'Connect a sync profile first.' }))

        const handlers = CubeRpcGroup.toLayer({
          'cube.getProgress': ({ puzzleId }) => requireAuth(store.getProgress(puzzleId ?? '2x2')),
          'cube.saveGuidedSolve': ({ puzzleId, solve }) =>
            Effect.gen(function* () {
              if (!authorized) {
                return yield* CubeAuthError.make({ reason: 'Connect a sync profile first.' })
              }
              if (!validGuidedSolve({ puzzle: PUZZLES[puzzleId], solve })) {
                return yield* CubeSyncError.make({ message: 'Invalid guided solve for this cube size.' })
              }
              const updatedAtMs = yield* Clock.currentTimeMillis
              yield* store.updateProgress((current) => ({ ...current, guidedSolve: solve, updatedAtMs }), puzzleId)
            }),
          'cube.completeLesson': ({ puzzleId, lessonId }) =>
            requireAuth(
              Effect.gen(function* () {
                const nowMs = yield* Clock.currentTimeMillis
                return yield* store.updateProgress(
                  (current) => markLessonComplete(current, lessonId, nowMs),
                  puzzleId ?? '2x2'
                )
              })
            ),
          'cube.recordDrillRep': ({ puzzleId, drillId }) =>
            requireAuth(
              Effect.gen(function* () {
                const nowMs = yield* Clock.currentTimeMillis
                return yield* store.updateProgress(
                  (current) => incrementDrillRep(current, drillId, nowMs),
                  puzzleId ?? '2x2'
                )
              })
            ),
          'cube.recordSolve': ({ puzzleId, scramble, durationMs, dnf }) =>
            requireAuth(
              Effect.gen(function* () {
                const nowMs = yield* Clock.currentTimeMillis
                const id = `solve-${nowMs}-${Math.round(durationMs)}`
                return yield* store.updateProgress(
                  (current) => appendSolve(current, { id, scramble, durationMs, createdAtMs: nowMs, dnf }, nowMs),
                  puzzleId ?? '2x2'
                )
              })
            ),
          'cube.deleteSolve': ({ puzzleId, solveId }) =>
            requireAuth(
              Effect.gen(function* () {
                const nowMs = yield* Clock.currentTimeMillis
                return yield* store.updateProgress((current) => removeSolve(current, solveId, nowMs), puzzleId ?? '2x2')
              })
            ),
          'cube.resetProgress': ({ puzzleId }) =>
            requireAuth(
              Effect.gen(function* () {
                const nowMs = yield* Clock.currentTimeMillis
                return yield* store.updateProgress(() => defaultProgress(nowMs), puzzleId ?? '2x2')
              })
            ),
        })

        const handle = yield* RpcServer.toHttpEffect(CubeRpcGroup).pipe(
          Effect.provide([handlers, RpcSerialization.layerJson])
        )
        return yield* handle
      })
    )
  })
)
