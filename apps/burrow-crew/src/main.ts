import { networkInterfaces } from 'node:os'

import type { ServerWebSocket } from 'bun'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Schedule from 'effect/Schedule'

import page from './index.html'
import { phoneAddresses } from './networks'
type Peer = { code: string; id: number }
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
  port: 3210,
  hostname: '0.0.0.0',
  routes: { '/': page },
  fetch(req, server) {
    const url = new URL(req.url)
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
    const id =
      join === null
        ? -1
        : Option.getOrUndefined(Arr.findFirst([2, 3, 4, 5, 6], (i) => room !== undefined && !M.has(room, i)))
    if (id === undefined || (join !== null && room === undefined) || (join === null && room !== undefined)) {
      return new Response(null, { status: 409 })
    }
    if (server.upgrade(req, { data: { code, id } })) {
      return
    }
    return new Response(null, { status: 400 })
  },
  websocket: {
    data: { code: '', id: -1 },
    idleTimeout: 0,
    maxPayloadLength: 16,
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
      M.set(room, id, ws)
      if (id === -1) {
        ws.send('room ' + code + ' ' + addresses)
      } else {
        ws.send('pad ' + id)
        Option.getOrUndefined(M.get(room, -1))?.send('join ' + id)
      }
    },
    message(ws, msg) {
      const { code, id } = ws.data
      if (id >= 2 && typeof msg === 'string' && /^[lrud]?b?$/.test(msg)) {
        const room = Option.getOrUndefined(M.get(rooms, code))
        if (room !== undefined) {
          Option.getOrUndefined(M.get(room, -1))?.send('key ' + id + ' ' + msg)
        }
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
        Option.getOrUndefined(M.get(room, -1))?.send('leave ' + id)
      }
    },
  },
})
