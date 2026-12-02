import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Base64Url from 'effect/encoding/Base64Url'
import * as Layer from 'effect/Layer'
import * as Redacted from 'effect/Redacted'
import * as Str from 'effect/String'

import { CalendarCryptoError } from './errors.js'

const version = 'v1'
const nonceSize = 12
const tagSize = 16
const algorithm = 'AES-GCM'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

const decodeEnvelope = (encoded: string) => {
  const [format, nonce, ciphertext, ...extra] = Str.split(encoded, '.')
  if (format !== version || nonce === undefined || ciphertext === undefined || extra.length !== 0) {
    return Effect.fail(CalendarCryptoError.make({ message: 'Invalid encrypted token format' }))
  }
  return Effect.all([Effect.fromResult(Base64Url.decode(nonce)), Effect.fromResult(Base64Url.decode(ciphertext))], {
    concurrency: 1,
  }).pipe(
    Effect.filterOrFail(
      ([iv, data]) => iv.length === nonceSize && data.length >= tagSize,
      () => CalendarCryptoError.make({ message: 'Invalid encrypted token size' })
    ),
    Effect.catchTag('EncodingError', () =>
      Effect.fail(CalendarCryptoError.make({ message: 'Invalid encrypted token encoding' }))
    )
  )
}

interface TokenCipherService {
  readonly encrypt: (sourceId: string, token: Redacted.Redacted<string>) => Effect.Effect<string, CalendarCryptoError>
  readonly decrypt: (
    sourceId: string,
    encrypted: string
  ) => Effect.Effect<Redacted.Redacted<string>, CalendarCryptoError>
}

export class TokenCipher extends Context.Service<TokenCipher, TokenCipherService>()(
  '@garage/calendar/crypto/TokenCipher'
) {
  static readonly make = Effect.fn('calendar.crypto.make')(function* (key: Redacted.Redacted<Uint8Array>) {
    const random = yield* SecureRandom.SecureRandom
    const keyBytes = Redacted.value(key)
    if (keyBytes.length !== 32) {
      return yield* CalendarCryptoError.make({ message: 'AES-256-GCM requires a 32-byte key' })
    }
    const cryptoKey = yield* Effect.tryPromise({
      try: () => crypto.subtle.importKey('raw', new Uint8Array(keyBytes), algorithm, false, ['encrypt', 'decrypt']),
      catch: () => CalendarCryptoError.make({ message: 'Could not import the token encryption key' }),
    })

    const encrypt = Effect.fn('calendar.crypto.encrypt')(function* (
      sourceId: string,
      token: Redacted.Redacted<string>
    ) {
      const nonce = yield* random.randomBytes(nonceSize)
      const encrypted = yield* Effect.tryPromise({
        try: () =>
          crypto.subtle.encrypt(
            { name: algorithm, iv: new Uint8Array(nonce), additionalData: encoder.encode(sourceId), tagLength: 128 },
            cryptoKey,
            encoder.encode(Redacted.value(token))
          ),
        catch: () => CalendarCryptoError.make({ message: 'Could not encrypt the token' }),
      })
      return `${version}.${Base64Url.encode(nonce)}.${Base64Url.encode(new Uint8Array(encrypted))}`
    })

    const decrypt = Effect.fn('calendar.crypto.decrypt')(function* (sourceId: string, encrypted: string) {
      const [nonce, data] = yield* decodeEnvelope(encrypted)
      const plaintext = yield* Effect.tryPromise({
        try: () =>
          crypto.subtle.decrypt(
            { name: algorithm, iv: new Uint8Array(nonce), additionalData: encoder.encode(sourceId), tagLength: 128 },
            cryptoKey,
            new Uint8Array(data)
          ),
        catch: () => CalendarCryptoError.make({ message: 'Could not authenticate the encrypted token' }),
      })
      return yield* Effect.try({
        try: () => Redacted.make(decoder.decode(plaintext)),
        catch: () => CalendarCryptoError.make({ message: 'Invalid token text' }),
      })
    })

    return { encrypt, decrypt }
  })

  static readonly layer = (key: Redacted.Redacted<Uint8Array>) => Layer.effect(this, this.make(key))
}
