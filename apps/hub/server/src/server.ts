import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as HttpApiBuilder from 'effect/http-api/HttpApiBuilder'
import * as HttpPlatform from 'effect/http/HttpPlatform'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import type * as Redacted from 'effect/Redacted'
import * as Str from 'effect/String'

import { HubApi } from './api.js'
import { HubEventBus } from './events.js'
import { HouseholdRepo } from './household.js'
import { hubMcpRoutes } from './mcp.js'
import { prepareGoogleOAuthRoutes } from './oauth-routes.js'
import { hubRpcRoutes } from './rpc.js'

const hubMetaHandlers = (demoMode: boolean) =>
  HttpApiBuilder.group(HubApi, 'hub', (handlers) =>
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

const staticRoutes = (webDist: string) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const router = yield* HttpRouter.HttpRouter
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const platform = yield* HttpPlatform.HttpPlatform
      const root = yield* fs.realPath(webDist)
      const notFound = HttpServerResponse.empty({ status: 404 })

      const findFile = Effect.fn('hub.web.findFile')(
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
        Effect.fn('hub.web.serve')(function* (request) {
          const pathname = resolveRequestPath(request.url)
          if (Option.isNone(pathname) || !Str.startsWith('/')(pathname.value)) {
            return notFound
          }

          const candidate = path.resolveWithin(root, Str.slice(1)(pathname.value))
          if (Option.isNone(candidate)) {
            return notFound
          }
          const relative = path.relative(root, candidate.value)
          // API, RPC, and MCP paths must never return the SPA shell.
          if (
            relative === 'api' ||
            Str.startsWith(`api${path.sep}`)(relative) ||
            relative === 'rpc' ||
            Str.startsWith(`rpc${path.sep}`)(relative) ||
            relative === 'mcp' ||
            Str.startsWith(`mcp${path.sep}`)(relative)
          ) {
            return notFound
          }

          const index = path.join(root, 'index.html')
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

export const buildHubRouter = ({
  demoMode,
  webDist,
  mcpToken,
}: {
  demoMode: boolean
  webDist: Option.Option<string>
  mcpToken: Option.Option<Redacted.Redacted<string>>
}) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const bus = yield* HubEventBus
      const household = yield* HouseholdRepo
      const api = HttpApiBuilder.layer(HubApi).pipe(Layer.provide(hubMetaHandlers(demoMode)))
      const { routes: oauth, googleOAuthConfigured } = yield* prepareGoogleOAuthRoutes
      const routes = Layer.mergeAll(
        api,
        oauth,
        hubRpcRoutes({ demoMode, googleOAuthConfigured, bus, household }),
        hubMcpRoutes({ bus, token: mcpToken })
      )
      return Option.isSome(webDist) ? Layer.merge(routes, staticRoutes(webDist.value)) : routes
    })
  )
