import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'
import * as HttpPlatform from 'effect/http/HttpPlatform'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as Str from 'effect/String'

import { PlannerApi } from './api.js'
import { plannerRpcRoutes } from './rpc.js'

const plannerMetaHandlers = (demoMode: boolean) =>
  HttpApiBuilder.group(PlannerApi, 'planner', (handlers) =>
    handlers.handle('health', () => Effect.succeed({ ok: true, demoMode }))
  )

const resolveRequestPath = (url: string) => {
  try {
    const [encodedPath] = Str.split(url, '?')
    const pathname = decodeURIComponent(encodedPath)
    return Str.includes('\0')(pathname) ? Option.none() : Option.some(pathname)
  } catch {
    return Option.none()
  }
}

const isServicePath = (relative: string, separator: string) =>
  relative === 'api' ||
  Str.startsWith(`api${separator}`)(relative) ||
  relative === 'rpc' ||
  Str.startsWith(`rpc${separator}`)(relative)

const staticRoutes = (webDist: string) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const router = yield* HttpRouter.HttpRouter
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const platform = yield* HttpPlatform.HttpPlatform
      const root = yield* fs.realPath(webDist)
      const index = path.join(root, 'index.html')
      const notFound = HttpServerResponse.empty({ status: 404 })

      const findFile = Effect.fn('planner.web.findFile')(
        function* (candidate: string) {
          const realPath = yield* fs.realPath(candidate)
          // Follow symlinks only within the build directory.
          if (Option.isNone(path.resolveWithin(root, path.relative(root, realPath)))) {
            return Option.none()
          }
          const info = yield* fs.stat(realPath)
          return info.type === 'File' ? Option.some(realPath) : Option.none()
        },
        Effect.catchReason('PlatformError', 'NotFound', () => Effect.succeedNone)
      )

      yield* router.add(
        'GET',
        '/*',
        Effect.fn('planner.web.serve')(function* (request) {
          const pathname = resolveRequestPath(request.url)
          if (Option.isNone(pathname) || !Str.startsWith('/')(pathname.value)) {
            return notFound
          }
          const requested = Str.slice(1)(pathname.value)
          const candidate = path.resolveWithin(root, requested)
          if (Option.isNone(candidate)) {
            return notFound
          }
          const relative = path.relative(root, candidate.value)
          if (isServicePath(requested, '/') || isServicePath(relative, path.sep)) {
            return notFound
          }

          const file = yield* findFile(relative === '' ? index : candidate.value)
          if (Option.isSome(file)) {
            return yield* platform.fileResponse(file.value)
          }
          const acceptsHtml = Str.includes('text/html')(request.headers['accept'] ?? '')
          if (relative !== '' && path.extname(relative) === '' && acceptsHtml) {
            const shell = yield* findFile(index)
            if (Option.isSome(shell)) {
              return yield* platform.fileResponse(shell.value)
            }
          }
          return notFound
        })
      )
    })
  )

export const buildPlannerRouter = ({ demoMode, webDist }: { demoMode: boolean; webDist: Option.Option<string> }) => {
  const api = HttpApiBuilder.layer(PlannerApi).pipe(Layer.provide(plannerMetaHandlers(demoMode)))
  const web = Option.isSome(webDist) ? staticRoutes(webDist.value) : Layer.empty
  return Layer.mergeAll(api, plannerRpcRoutes, web)
}
