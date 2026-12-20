import { CubeAuthError } from '@garage/cube'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

export const SESSION_COOKIE_NAME = 'cube_session'
const COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
const SYNC_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{2,31}$/

const encoder = new TextEncoder()

const toHex = (bytes: Uint8Array): string =>
  Arr.join(
    Arr.map(Array.from(bytes), (byte) => Str.padStart(2, '0')(byte.toString(16))),
    ''
  )

const constantTimeEqual = (left: string, right: string): boolean => {
  if (left.length !== right.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < left.length; i++) {
    const a = Option.getOrElse(Str.charCodeAt(i)(left), () => 0)
    const b = Option.getOrElse(Str.charCodeAt(i)(right), () => 0)
    diff |= a ^ b
  }
  return diff === 0
}

export const normalizeSyncCode = (raw: string): Option.Option<string> => {
  const normalized = Str.toLowerCase(Str.trim(raw))
  return SYNC_CODE_PATTERN.test(normalized) ? Option.some(normalized) : Option.none()
}

export const signSession = Effect.fn('cube.auth.signSession')(function* (syncCode: string, secret: string) {
  const key = yield* Effect.tryPromise({
    try: () =>
      crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    catch: () => CubeAuthError.make({ reason: 'Signing key unavailable' }),
  })
  const sig = yield* Effect.tryPromise({
    try: () => crypto.subtle.sign('HMAC', key, encoder.encode(syncCode)),
    catch: () => CubeAuthError.make({ reason: 'Could not sign session' }),
  })
  return `${syncCode}.${toHex(new Uint8Array(sig))}`
})

export const verifySession = Effect.fn('cube.auth.verifySession')(function* (cookieValue: string, secret: string) {
  const dotIdx = Str.indexOf('.')(cookieValue)
  if (Option.isNone(dotIdx) || dotIdx.value <= 0) {
    return Option.none<string>()
  }
  const syncCode = Str.slice(0, dotIdx.value)(cookieValue)
  if (Option.isNone(normalizeSyncCode(syncCode))) {
    return Option.none<string>()
  }
  const expected = yield* signSession(syncCode, secret).pipe(Effect.option)
  if (Option.isNone(expected)) {
    return Option.none<string>()
  }
  return constantTimeEqual(cookieValue, expected.value) ? Option.some(syncCode) : Option.none<string>()
})

export const hashPin = Effect.fn('cube.auth.hashPin')(function* (pin: string, syncCode: string) {
  const digest = yield* Effect.tryPromise({
    try: () => crypto.subtle.digest('SHA-256', encoder.encode(`cube-pin:${syncCode}:${pin}`)),
    catch: () => CubeAuthError.make({ reason: 'Could not hash PIN' }),
  })
  return toHex(new Uint8Array(digest))
})

export const verifyPinHash = Effect.fn('cube.auth.verifyPinHash')(function* (
  candidatePin: string,
  syncCode: string,
  storedHash: string
) {
  const candidateHash = yield* hashPin(candidatePin, syncCode)
  return constantTimeEqual(candidateHash, storedHash)
})

export const formatSessionCookie = ({
  signedValue,
  secure,
}: {
  readonly signedValue: string
  readonly secure: boolean
}): string => {
  const base = `${SESSION_COOKIE_NAME}=${signedValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE_SECONDS}`
  return secure ? `${base}; Secure` : base
}

export const clearSessionCookie = (secure: boolean): string => {
  const base = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  return secure ? `${base}; Secure` : base
}

export const parseCookieHeader = ({
  header,
  name,
}: {
  readonly header: Option.Option<string>
  readonly name: string
}): Option.Option<string> => {
  if (Option.isNone(header) || header.value === '') {
    return Option.none()
  }
  const rawHeader = header.value
  const pairs = Str.split(rawHeader, ';')
  for (const pair of pairs) {
    const trimmed = Str.trim(pair)
    const eq = Str.indexOf('=')(trimmed)
    if (Option.isSome(eq) && eq.value > 0 && Str.slice(0, eq.value)(trimmed) === name) {
      return Option.some(Str.slice(eq.value + 1)(trimmed))
    }
  }
  return Option.none()
}
