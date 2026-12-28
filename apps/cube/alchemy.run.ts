import { DurableObject, providers, state, Worker } from '@alchemy.run/cloudflare'
import { Stack, Stage } from 'alchemy'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as Redacted from 'effect/Redacted'
import * as Str from 'effect/String'

export default Stack(
  'CubeTrainer',
  {
    providers: providers(),
    state: state(),
  },
  Effect.gen(function* () {
    const production = (yield* Stage) === 'prod'
    const sessionSecretConfig = Config.Redacted('CUBE_SESSION_SECRET')
    const sessionSecret = yield* production
      ? sessionSecretConfig
      : sessionSecretConfig.pipe(Config.withDefault(Redacted.make('preview-cube-session-secret')))
    const routing = production ? { domain: 'cube.jordangarrison.dev', workersDev: true } : { workersDev: true }
    const destination = production
      ? yield* Config.String('CUBE_OTEL_DESTINATION').pipe(Config.withDefault(''), Config.map(Str.trim))
      : ''
    const worker = yield* Worker('Cube', {
      ...routing,
      routes: [],
      observability: {
        // Preserve Alchemy's default Worker logs when overriding tracing.
        enabled: true,
        logs: { enabled: true, invocationLogs: true },
        traces:
          destination === ''
            ? { enabled: false }
            : { enabled: true, persist: false, headSamplingRate: 1, destinations: [destination] },
      },
      main: './server/src/worker.ts',
      compatibility: { date: '2026-11-01', flags: ['nodejs_compat'] },
      assets: { directory: './web/dist', runWorkerFirst: ['/api/*'] },
      env: {
        PROFILE: DurableObject('CubeProfile'),
        CUBE_SESSION_SECRET: sessionSecret,
      },
    })
    return { url: worker.url }
  })
)
