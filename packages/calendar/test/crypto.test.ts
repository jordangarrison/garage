import { assert, it } from '@effect/vitest'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Redacted from 'effect/Redacted'
import * as Str from 'effect/String'

import { CalendarCryptoError, TokenCipher } from '../src/index.js'

const cipherLayer = TokenCipher.layer(Redacted.make(new Uint8Array(32))).pipe(
  Layer.provide(SecureRandom.layerWebCrypto)
)

it.effect('round-trips and authenticates a refresh token using a fresh nonce per encryption', () =>
  Effect.gen(function* () {
    const cipher = yield* TokenCipher
    const token = Redacted.make('sample-token-only')
    const first = yield* cipher.encrypt('demo-source', token)
    const second = yield* cipher.encrypt('demo-source', token)
    const plaintext = yield* cipher.decrypt('demo-source', first)
    assert.notStrictEqual(first, second)
    assert.strictEqual(Redacted.value(plaintext), Redacted.value(token))

    const [version, nonce, data] = Str.split(first, '.')
    const firstByte = data?.[0]
    const tampered = `${version}.${nonce}.${firstByte === 'A' ? 'B' : 'A'}${Str.slice(1)(data ?? '')}`
    const tamperError = yield* Effect.flip(cipher.decrypt('demo-source', tampered))
    const scopeError = yield* Effect.flip(cipher.decrypt('another-demo-source', first))
    assert.instanceOf(tamperError, CalendarCryptoError)
    assert.instanceOf(scopeError, CalendarCryptoError)
  }).pipe(Effect.provide(cipherLayer))
)

it.effect('rejects a key with the wrong length', () =>
  Effect.gen(function* () {
    const error = yield* TokenCipher.make(Redacted.make(new Uint8Array(16))).pipe(Effect.flip)
    assert.instanceOf(error, CalendarCryptoError)
  }).pipe(Effect.provide(SecureRandom.layerWebCrypto))
)
