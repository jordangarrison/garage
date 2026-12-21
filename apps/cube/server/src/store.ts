import type { SyncKvStorage } from '@cloudflare/workers-types'
import { defaultProgress, ProfileProgress } from '@garage/cube'
import type { PuzzleId } from '@garage/cube'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as HashMap from 'effect/HashMap'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Schema from 'effect/Schema'

const progressKvKey = (puzzleId: PuzzleId): string => `progress:${puzzleId}`

export interface CubeProfileStoreShape {
  readonly syncCode: string
  readonly sessionSecret: string
  readonly getProgress: (puzzleId?: PuzzleId) => Effect.Effect<ProfileProgress>
  readonly updateProgress: (
    fn: (current: ProfileProgress) => ProfileProgress,
    puzzleId?: PuzzleId
  ) => Effect.Effect<ProfileProgress>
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
        const progressRef = yield* Ref.make(HashMap.empty<PuzzleId, ProfileProgress>())
        const pinHashRef = yield* Ref.make(Option.none<string>())
        return {
          syncCode,
          sessionSecret,
          getProgress: (puzzleId = '2x2') =>
            Ref.get(progressRef).pipe(
              Effect.map((map) => Option.getOrElse(HashMap.get(map, puzzleId), () => defaultProgress(0))),
              Effect.withSpan('cube.store.getProgress')
            ),
          updateProgress: (fn, puzzleId = '2x2') =>
            Ref.modify(progressRef, (map) => {
              const current = Option.getOrElse(HashMap.get(map, puzzleId), () => defaultProgress(0))
              const next = fn(current)
              return [next, HashMap.set(map, puzzleId, next)] as const
            }).pipe(Effect.withSpan('cube.store.updateProgress')),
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
  }) => {
    const readFor = (puzzleId: PuzzleId): ProfileProgress => {
      const raw = kv.get(progressKvKey(puzzleId)) ?? (puzzleId === '2x2' ? kv.get('progress') : undefined)
      if (raw === undefined) {
        return defaultProgress(0)
      }
      return Option.getOrElse(Schema.decodeUnknownOption(ProfileProgress)(raw), () => defaultProgress(0))
    }

    return Layer.succeed(this, {
      syncCode,
      sessionSecret,
      getProgress: (puzzleId = '2x2') =>
        Effect.sync(() => readFor(puzzleId)).pipe(Effect.withSpan('cube.store.getProgress')),
      updateProgress: (fn, puzzleId = '2x2') =>
        Effect.sync(() => {
          const next = fn(readFor(puzzleId))
          kv.put(progressKvKey(puzzleId), next)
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
}
