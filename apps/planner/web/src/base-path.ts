import * as Str from 'effect/String'

export const plannerBasePath = (path: string): string => {
  const segment = Str.replaceAll(/^\/+|\/+$/gu, '')(path)
  return segment === '' ? '/' : `/${segment}/`
}

export const plannerSocketUrl = ({ base, origin }: { readonly base: string; readonly origin: string }): string => {
  const url = new URL(`${base}rpc`, origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}
