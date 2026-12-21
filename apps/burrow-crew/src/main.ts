import { networkInterfaces } from 'node:os'

import type { ServerWebSocket } from 'bun'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Schedule from 'effect/Schedule'

import { randomId } from './identifier'
import page from './index.html'
import { phoneAddresses } from './networks'
import { phoneSeat } from './seats'
type Peer = { controller: string; session: string; code: string; id: number; tv: boolean }
type Socket = ServerWebSocket<Peer>
const rooms = M.empty<string, M.MutableHashMap<number, Socket>>()
let addresses = phoneAddresses(networkInterfaces())
Effect.runFork(
  Effect.repeat(
    Effect.sync(() => {
      const current = phoneAddresses(networkInterfaces())
      if (current === addresses) {
        return
      }
      addresses = current
      for (const [code, room] of rooms) {
        Option.getOrUndefined(M.get(room, -1))?.send('room ' + code + ' ' + addresses)
      }
    }),
    Schedule.spaced('5 seconds')
  )
)
Bun.serve({
  development: Arr.contains(Bun.argv, '--dev'),
  port: Arr.contains(Bun.argv, '--dev') ? 3211 : Arr.contains(Bun.argv, '--candidate') ? 3212 : 3210,
  hostname: '0.0.0.0',
  routes: { '/': page },
  fetch(req, server) {
    const url = new URL(req.url)
    if (url.pathname === '/health') {
      return new Response(String(M.size(rooms)))
    }
    const session = url.searchParams.get('session') ?? ''
    if (url.pathname === '/resume') {
      for (const [code, room] of rooms) {
        if (session !== '' && Option.getOrUndefined(M.get(room, -1))?.data.session === session) {
          return new Response(code)
        }
      }
      return new Response(null, { status: 404 })
    }
    if (url.pathname !== '/room' || req.headers.get('origin') !== url.origin) {
      return new Response(null, { status: 403 })
    }
    const join = url.searchParams.get('join')
    let code = join ?? ''
    if (join === null) {
      do {
        code = String(1000 + ((crypto.getRandomValues(new Uint16Array(1))[0] ?? 0) % 9000))
      } while (M.has(rooms, code) && M.size(rooms) < 9000)
    }
    const room = Option.getOrUndefined(M.get(rooms, code))
    const host = room === undefined ? undefined : Option.getOrUndefined(M.get(room, -1))
    if (join !== null && session !== '' && host?.data.session !== session) {
      return new Response(null, { status: 409 })
    }
    const id =
      join === null
        ? -1
        : Option.getOrUndefined(
            phoneSeat({
              preferred: session === '' ? -1 : Number(url.searchParams.get('seat') ?? -1),
              tv: host?.data.tv === true,
              occupied: (seat) => room === undefined || M.has(room, seat),
            })
          )
    if (id === undefined || (join !== null && room === undefined) || (join === null && room !== undefined)) {
      return new Response(null, { status: 409 })
    }
    const headers = new Headers()
    let controller = ''
    if (join !== null) {
      const name = 'burrow-' + code
      const saved = new Bun.CookieMap(req.headers.get('cookie') ?? '').get(name) ?? ''
      controller = /^[a-f0-9]{32}$/.test(saved) ? saved : randomId()
      headers.set('Set-Cookie', name + '=' + controller + '; Path=/room; HttpOnly; SameSite=Strict')
    }
    if (
      server.upgrade(req, {
        headers,
        data: {
          code,
          controller,
          id,
          session: host?.data.session ?? (/^[a-f0-9]{32}$/.test(session) ? session : ''),
          tv: join === null && url.searchParams.has('tv'),
        },
      })
    ) {
      return
    }
    return new Response(null, { status: 400 })
  },
  websocket: {
    data: { controller: '', session: '', code: '', id: -1, tv: false },
    idleTimeout: 0,
    maxPayloadLength: 32,
    open(ws) {
      const { code, id } = ws.data
      if (id === -1) {
        M.set(rooms, code, M.empty<number, Socket>())
      }
      const room = Option.getOrUndefined(M.get(rooms, code))
      if (room === undefined || M.has(room, id)) {
        ws.close()
        return
      }
      if (id !== -1 && Arr.some([...M.values(room)], (peer) => peer.data.controller === ws.data.controller)) {
        ws.close()
        return
      }
      M.set(room, id, ws)
      if (id === -1) {
        ws.send('room ' + code + ' ' + addresses)
      } else {
        ws.send('pad ' + id + ' ' + ws.data.session)
        Option.getOrUndefined(M.get(room, -1))?.send('join ' + id + ' ' + ws.data.controller)
      }
    },
    message(ws, msg) {
      const { code, id } = ws.data
      const room = Option.getOrUndefined(M.get(rooms, code))
      if (room === undefined || typeof msg !== 'string' || Option.getOrUndefined(M.get(room, id)) !== ws) {
        return
      }
      if (id === -1) {
        if (msg === 'tv' || msg === 'desktop') {
          ws.data.tv = msg === 'tv'
          ws.send('mode ' + msg)
        } else if (
          /^menu [0-6] [0-3s] (Start game|Start mine|Next mine|Pause|Resume|Retry mine|Play again|hide|won|lost|lastloss|final)$/.test(
            msg
          )
        ) {
          Option.getOrUndefined(M.get(room, Number(msg[5])))?.send(msg)
        }
        return
      }
      const host = Option.getOrUndefined(M.get(room, -1))
      if (/^(play|advance|retry|again)$/.test(msg)) {
        host?.send(msg + ' ' + id)
      } else if (/^[lrud]?b?$/.test(msg)) {
        host?.send('key ' + id + ' ' + msg)
      }
    },
    close(ws) {
      const { code, id } = ws.data
      const room = Option.getOrUndefined(M.get(rooms, code))
      if (room === undefined || Option.getOrUndefined(M.get(room, id)) !== ws) {
        return
      }
      M.remove(room, id)
      if (id === -1) {
        M.remove(rooms, code)
        for (const pad of M.values(room)) {
          pad.close()
        }
      } else {
        Option.getOrUndefined(M.get(room, -1))?.send('leave ' + id + ' ' + ws.data.controller)
      }
    },
  },
})
