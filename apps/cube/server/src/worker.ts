import type { DurableObjectNamespace, DurableObjectState, ExecutionContext, Fetcher } from '@cloudflare/workers-types'
import * as Effect from 'effect/Effect'
import * as HashSet from 'effect/HashSet'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServer from 'effect/http/HttpServer'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { clearSessionCookie, normalizeSyncCode, parseCookieHeader, SESSION_COOKIE_NAME, verifySession } from './auth.js'
import { CubeRoutes } from './routes.js'
import { CubeProfileStore } from './store.js'

interface Env {
  readonly PROFILE: DurableObjectNamespace
  readonly ASSETS: Fetcher
  readonly CUBE_SESSION_SECRET?: string
}

const DEFAULT_DEV_SECRET = 'local-dev-cube-session-secret'

const ConnectSyncCode = Schema.Struct({
  syncCode: Schema.String,
})

const sessionSecret = (env: Env): string => {
  const raw = Str.trim(env.CUBE_SESSION_SECRET ?? '')
  return raw.length > 0 ? raw : DEFAULT_DEV_SECRET
}

export class CubeProfile {
  private app: Option.Option<ReturnType<CubeProfile['makeApp']>> = Option.none()
  private readonly ctx: DurableObjectState
  private readonly env: Env

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx
    this.env = env
  }

  private makeApp(syncCode: string) {
    const storeLayer = CubeProfileStore.kvLayer({
      syncCode,
      sessionSecret: sessionSecret(this.env),
      kv: this.ctx.storage.kv,
    })
    return HttpRouter.toWebHandler(CubeRoutes.pipe(Layer.provide([storeLayer, HttpServer.layerServices])), {
      disableLogger: true,
    })
  }

  // @effect-diagnostics-next-line asyncFunction:off -- Cloudflare Durable Object fetch entry point.
  async fetch(request: Request): Promise<Response> {
    const syncCode = request.headers.get('x-cube-sync-code') ?? ''
    const app = Option.getOrElse(this.app, () => {
      const created = this.makeApp(syncCode)
      this.app = Option.some(created)
      return created
    })
    return app.handler(request)
  }
}

const forwardToProfile = (
  request: Request,
  env: Env,
  syncCode: string,
  url: URL
): Promise<Awaited<ReturnType<Fetcher['fetch']>>> => {
  const headers = new Headers(request.headers)
  headers.set('x-cube-sync-code', syncCode)
  headers.set('x-forwarded-proto', Str.slice(0, -1)(url.protocol))
  return env.PROFILE.getByName(syncCode).fetch(url.href, {
    method: request.method,
    headers,
    body: request.body,
  })
}

export const workerUrl = (href: string): URL => {
  const url = new URL(href)
  // Effect RPC appends a slash when it posts to an empty relative path.
  if (url.pathname === '/api/rpc/') {
    url.pathname = '/api/rpc'
  }
  return url
}

// @effect-diagnostics-next-line asyncFunction:off -- Cloudflare Worker request boundary.
const handleApi = async (
  request: Request,
  env: Env,
  url: URL
): Promise<Awaited<ReturnType<Fetcher['fetch']>> | Response> => {
  if (url.pathname === '/api/health') {
    return Response.json({ ok: true })
  }

  if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
    const secure = url.protocol === 'https:'
    return Response.json(
      { syncCode: '', authenticated: false, hasPin: false },
      {
        status: 200,
        headers: { 'set-cookie': clearSessionCookie(secure) },
      }
    )
  }

  const secret = sessionSecret(env)

  if (url.pathname === '/api/auth/connect' && request.method === 'POST') {
    const rawBody = await request
      .clone()
      .json()
      .catch(() => undefined)
    const parsed = Schema.decodeUnknownOption(ConnectSyncCode)(rawBody)
    if (Option.isNone(parsed)) {
      return Response.json({ error: 'Invalid request body' }, { status: 400 })
    }
    const syncCode = normalizeSyncCode(parsed.value.syncCode)
    if (Option.isNone(syncCode)) {
      return Response.json({ error: 'Sync code must be 3-32 lowercase letters, numbers, or dashes.' }, { status: 400 })
    }
    return forwardToProfile(request, env, syncCode.value, url)
  }

  const cookie = parseCookieHeader({
    header: Option.fromNullishOr(request.headers.get('cookie')),
    name: SESSION_COOKIE_NAME,
  })
  let verified = Option.none<string>()
  if (Option.isSome(cookie)) {
    // ast-grep-ignore: no-runpromise-in-effect -- Cloudflare Worker fetch boundary.
    verified = await Effect.runPromise(verifySession(cookie.value, secret))
  }

  if (url.pathname === '/api/auth/status') {
    if (Option.isNone(verified)) {
      return Response.json({ syncCode: '', authenticated: false, hasPin: false })
    }
    return forwardToProfile(request, env, verified.value, url)
  }

  if (url.pathname === '/api/rpc') {
    if (Option.isNone(verified)) {
      return Response.json({ error: 'Connect a sync profile first.' }, { status: 401 })
    }
    return forwardToProfile(request, env, verified.value, url)
  }

  return Response.json({ error: 'Not found' }, { status: 404 })
}

const routes = HashSet.fromIterable([
  '/api/health',
  '/api/auth/status',
  '/api/auth/connect',
  '/api/auth/logout',
  '/api/rpc',
])

export const traceRoute = (url: URL) => (HashSet.has(routes, url.pathname) ? url.pathname : '/api/other')

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = workerUrl(request.url)
    if (!Str.startsWith('/api/')(url.pathname)) {
      return env.ASSETS.fetch(request)
    }
    // @effect-diagnostics-next-line asyncFunction:off -- Workers owns the span lifetime.
    return ctx.tracing.enterSpan('cube.api', async (span) => {
      span.setAttribute('http.route', traceRoute(url))
      try {
        const response = await handleApi(request, env, url)
        span.setAttribute('http.response.status_code', response.status)
        if (response.status >= 500) {
          span.setStatus({ code: 'error' })
        }
        return response
      } catch (error) {
        span.setStatus({ code: 'error' })
        throw error
      }
    })
  },
}
