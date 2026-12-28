import { assert, it } from '@effect/vitest'
import { defaultProgress, ProfileProgress } from '@garage/cube'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServer from 'effect/http/HttpServer'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { describe } from 'vitest'

import { CubeRoutes } from '../src/routes.js'
import { CubeProfileStore } from '../src/store.js'
import { traceRoute, workerUrl } from '../src/worker.js'

const AuthStatusResponse = Schema.Struct({
  syncCode: Schema.String,
  authenticated: Schema.Boolean,
  hasPin: Schema.Boolean,
})

const ConnectPayloadJson = Schema.fromJsonString(
  Schema.Struct({
    syncCode: Schema.String,
    pin: Schema.String,
  })
)

const makeTestHandler = (syncCode = 'jordan') => {
  const storeLayer = CubeProfileStore.memoryLayer({
    syncCode,
    sessionSecret: 'test-secret-key',
  })
  return HttpRouter.toWebHandler(CubeRoutes.pipe(Layer.provide([storeLayer, HttpServer.layerServices])), {
    disableLogger: true,
  })
}

describe('Cube Worker routes and auth', () => {
  it.effect('connects a sync profile with optional PIN, issues signed cookie, and verifies auth status', () =>
    Effect.gen(function* () {
      const app = makeTestHandler('jordan')

      const healthRes = yield* Effect.promise(() => app.handler(new Request('http://localhost/api/health')))
      assert.strictEqual(healthRes.status, 200)

      const anonRes = yield* Effect.promise(() => app.handler(new Request('http://localhost/api/auth/status')))
      const anonJson = yield* Effect.promise(() => anonRes.json())
      const anon = yield* Schema.decodeUnknownEffect(AuthStatusResponse)(anonJson)
      assert.strictEqual(anon.authenticated, false)

      const connectBody = yield* Schema.encodeEffect(ConnectPayloadJson)({ syncCode: 'jordan', pin: '1234' })
      const connectRes = yield* Effect.promise(() =>
        app.handler(
          new Request('http://localhost/api/auth/connect', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: connectBody,
          })
        )
      )
      assert.strictEqual(connectRes.status, 200)
      const setCookie = connectRes.headers.get('set-cookie') ?? ''
      assert.isTrue(Str.includes('cube_session=')(setCookie))
      const [cookiePair = ''] = Str.split(setCookie, ';')

      const authedRes = yield* Effect.promise(() =>
        app.handler(new Request('http://localhost/api/auth/status', { headers: { cookie: cookiePair } }))
      )
      const authedJson = yield* Effect.promise(() => authedRes.json())
      const authed = yield* Schema.decodeUnknownEffect(AuthStatusResponse)(authedJson)
      assert.strictEqual(authed.authenticated, true)
      assert.strictEqual(authed.syncCode, 'jordan')
      assert.strictEqual(authed.hasPin, true)

      yield* Effect.forEach(
        ['/api/rpc/', '/api/rpc'],
        (path) =>
          Effect.gen(function* () {
            assert.strictEqual(workerUrl(`http://localhost${path}`).pathname, '/api/rpc')
            const response = yield* Effect.promise(() =>
              app.handler(
                new Request(workerUrl(`http://localhost${path}`), {
                  method: 'POST',
                  headers: { cookie: cookiePair, 'content-type': 'application/json' },
                  body: '{"_tag":"Request","id":"1","tag":"cube.getProgress","payload":{"puzzleId":"5x5"},"headers":[]}',
                })
              )
            )
            assert.strictEqual(response.status, 200)
            const result = yield* Effect.promise(() => response.json())
            const replies = yield* Schema.decodeUnknownEffect(
              Schema.Array(
                Schema.TaggedStruct('Exit', {
                  requestId: Schema.Literal('1'),
                  exit: Schema.TaggedStruct('Success', { value: ProfileProgress }),
                })
              )
            )(result)
            assert.deepEqual(replies[0]?.exit.value, defaultProgress())
          }),
        { concurrency: 1 }
      )

      const wrongPinBody = yield* Schema.encodeEffect(ConnectPayloadJson)({ syncCode: 'jordan', pin: '9999' })
      const wrongPinRes = yield* Effect.promise(() =>
        app.handler(
          new Request('http://localhost/api/auth/connect', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: wrongPinBody,
          })
        )
      )
      assert.strictEqual(wrongPinRes.status, 401)

      yield* Effect.promise(() => app.dispose())
    })
  )
})

it('limits trace attributes to known routes and normalizes RPC paths', () => {
  assert.equal(traceRoute(workerUrl('https://example.com/api/rpc/?x=unknown')), '/api/rpc')
  assert.equal(traceRoute(workerUrl('https://example.com/api/auth/connect?x=unknown')), '/api/auth/connect')
  assert.equal(traceRoute(workerUrl('https://example.com/api/unrecognized/123')), '/api/other')
})
