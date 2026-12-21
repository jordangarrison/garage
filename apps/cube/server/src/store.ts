import type { SyncKvStorage } from '@cloudflare/workers-types'
import { defaultProgress, ProfileProgress } from '@garage/cube'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Schema from 'effect/Schema'

export interface CubeProfileStoreShape {
  readonly syncCode: string
  readonly sessionSecret: string
  readonly getProgress: Effect.Effect<ProfileProgress>
  readonly updateProgress: (fn: (current: ProfileProgress) => ProfileProgress) => Effect.Effect<ProfileProgress>
  readonly getPinHash: Effect.Effect<Option.Option<string>>
  readonly setPinHash: (hash: string) => Effect.Effect<void>
}

export class CubeProfileStore extends Context.Service<CubeProfileStore, CubeProfileStoreShape>()(
  '@garage/cube-server/store/CubeProfileStore'
) {
  static readonly memoryLayer = ({
    syncCode,
    sessionSecret,
  }: {
    readonly syncCode: string
    readonly sessionSecret: string
  }) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const progressRef = yield* Ref.make(defaultProgress(0))
        const pinHashRef = yield* Ref.make(Option.none<string>())
        return {
          syncCode,
          sessionSecret,
          getProgress: Ref.get(progressRef).pipe(Effect.withSpan('cube.store.getProgress')),
          updateProgress: (fn) => Ref.updateAndGet(progressRef, fn).pipe(Effect.withSpan('cube.store.updateProgress')),
          getPinHash: Ref.get(pinHashRef).pipe(Effect.withSpan('cube.store.getPinHash')),
          setPinHash: (hash) => Ref.set(pinHashRef, Option.some(hash)).pipe(Effect.withSpan('cube.store.setPinHash')),
        }
      })
    )

  static readonly kvLayer = ({
    syncCode,
    sessionSecret,
    kv,
  }: {
    readonly syncCode: string
    readonly sessionSecret: string
    readonly kv: SyncKvStorage
  }) =>
    Layer.succeed(this, {
      syncCode,
      sessionSecret,
      getProgress: Effect.sync(() => {
        const raw = kv.get('progress')
        if (raw === undefined) {
          return defaultProgress(0)
        }
        return Option.getOrElse(Schema.decodeUnknownOption(ProfileProgress)(raw), () => defaultProgress(0))
      }).pipe(Effect.withSpan('cube.store.getProgress')),
      updateProgress: (fn) =>
        Effect.sync(() => {
          const raw = kv.get('progress')
          const current =
            raw === undefined
              ? defaultProgress(0)
              : Option.getOrElse(Schema.decodeUnknownOption(ProfileProgress)(raw), () => defaultProgress(0))
          const next = fn(current)
          kv.put('progress', next)
          return next
        }).pipe(Effect.withSpan('cube.store.updateProgress')),
      getPinHash: Effect.sync(() => {
        const raw = kv.get('pinHash')
        return typeof raw === 'string' && raw.length > 0 ? Option.some(raw) : Option.none()
      }).pipe(Effect.withSpan('cube.store.getPinHash')),
      setPinHash: (hash) =>
        Effect.sync(() => {
          kv.put('pinHash', hash)
        }).pipe(Effect.withSpan('cube.store.setPinHash')),
    })
}
