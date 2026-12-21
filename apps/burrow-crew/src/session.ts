import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { Mine } from './game'

export function restore(saved: string) {
  const [session = '', mode, level, points, count, stage] = Str.split(saved, ':')
  const mine = new Mine()
  if (/^[a-f0-9]{32}$/.test(session) && mine.restore(Number(level), Number(points), Number(count), stage === 'won')) {
    return { session, tv: mode === 'tv', mine }
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let id = ''
  for (const byte of bytes) {
    id += Str.padStart(2, '0')(byte.toString(16))
  }
  return { session: id, tv: false, mine }
}

const key = 'burrow-session-v1'
export function loadSession() {
  return restore(Option.getOrElse(Option.liftThrowable(() => sessionStorage.getItem(key) ?? '')(), () => ''))
}

export function saveSession({ session, tv, mine }: ReturnType<typeof restore>) {
  const saved = session + ':' + (tv ? 'tv' : 'desktop') + ':' + mine.checkpoint()
  Option.liftThrowable(() => sessionStorage.setItem(key, saved))()
}

// Load fresh assets only once the relay (and, for phones, the original host) is back.
export function reconnect({
  path,
  ready,
  expired,
}: {
  path: string
  ready: (code: string) => void
  expired: () => void
}) {
  const deadline = performance.now() + 120_000
  function retry() {
    if (performance.now() >= deadline) {
      expired()
      return
    }
    window.setTimeout(() => {
      const request = new XMLHttpRequest()
      request.open('GET', path)
      request.timeout = 4000
      request.onloadend = () => {
        if (request.status === 200) {
          ready(request.responseText)
        } else {
          retry()
        }
      }
      request.send()
    }, 1200)
  }
  retry()
}
