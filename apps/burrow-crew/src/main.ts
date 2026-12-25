import { networkInterfaces } from 'node:os'

import type { ServerWebSocket } from 'bun'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Schedule from 'effect/Schedule'
import * as Str from 'effect/String'

import { parseAction } from './hub'
import { randomId } from './identifier'
import page from './index.html'
import { phoneAddresses } from './networks'
import { ColorBook } from './palette'
import { ReservedSeats } from './seats'
type Peer = { controller: string; session: string; code: string; id: number; tv: boolean }
type Socket = ServerWebSocket<Peer>
type Room = { peers: M.MutableHashMap<number, Socket>; seats: ReservedSeats; colors: ColorBook }
const rooms = M.empty<string, Room>()
function broadcastColors(room: Room) {
  const payload = 'colors ' + room.colors.serialize()
  for (const peer of M.values(room.peers)) {
    peer.send(payload)
  }
}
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
        Option.getOrUndefined(M.get(room.peers, -1))?.send('room ' + code + ' ' + addresses)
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
        if (session !== '' && Option.getOrUndefined(M.get(room.peers, -1))?.data.session === session) {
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
    const host = room === undefined ? undefined : Option.getOrUndefined(M.get(room.peers, -1))
    if (join !== null && session !== '' && host?.data.session !== session) {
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
    const id =
      join === null
        ? -1
        : room === undefined
          ? undefined
          : Option.getOrUndefined(
              room.seats.available({
                controller,
                preferred: session === '' ? -1 : Number(url.searchParams.get('seat') ?? -1),
                tv: host?.data.tv === true,
                occupied: (seat) => M.has(room.peers, seat),
              })
            )
    if (id === undefined || (join === null && room !== undefined)) {
      return new Response(null, { status: 409 })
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
    maxPayloadLength: 128,
    open(ws) {
      const { code, id } = ws.data
      if (id === -1) {
        M.set(rooms, code, { peers: M.empty<number, Socket>(), seats: new ReservedSeats(), colors: new ColorBook() })
      }
      const room = Option.getOrUndefined(M.get(rooms, code))
      if (room === undefined || M.has(room.peers, id)) {
        ws.close()
        return
      }
      if (id !== -1 && Arr.some([...M.values(room.peers)], (peer) => peer.data.controller === ws.data.controller)) {
        ws.close()
        return
      }
      M.set(room.peers, id, ws)
      if (id === -1) {
        ws.send('room ' + code + ' ' + addresses)
      } else {
        room.seats.release(id)
        room.colors.assign(id, ws.data.controller)
        ws.send('pad ' + id + ' ' + ws.data.session)
        Option.getOrUndefined(M.get(room.peers, -1))?.send('join ' + id + ' ' + ws.data.controller)
        broadcastColors(room)
      }
    },
    message(ws, msg) {
      const { code, id } = ws.data
      const room = Option.getOrUndefined(M.get(rooms, code))
      if (room === undefined || typeof msg !== 'string' || Option.getOrUndefined(M.get(room.peers, id)) !== ws) {
        return
      }
      if (id === -1) {
        if (msg === 'tv' || msg === 'desktop') {
          ws.data.tv = msg === 'tv'
          if (!ws.data.tv) {
            room.seats.release(0)
            room.seats.release(1)
          }
          ws.send('mode ' + msg)
        } else if (/^free ([0-9]|1[01])$/.test(msg)) {
          const seat = Number(Str.slice(5)(msg))
          if (!M.has(room.peers, seat)) {
            room.seats.release(seat)
            room.colors.release(seat)
            ws.send(msg)
            broadcastColors(room)
          }
        } else if (
          /^menu ([0-9]|1[01]) [0-9s] (Start game|Start mine|Start zone|Next mine|Next zone|Pause|Resume|Retry mine|Retry zone|Play again|hide|won|lost|lastloss|final)$/.test(
            msg
          )
        ) {
          const seat = Number(Str.split(msg, ' ')[1])
          Option.getOrUndefined(M.get(room.peers, seat))?.send(msg)
        } else if (
          /^action ([0-9]|1[01]) [a-zA-Z]+$/.test(msg) &&
          Option.isSome(parseAction(Str.split(msg, ' ')[2] ?? ''))
        ) {
          const seat = Number(Str.split(msg, ' ')[1])
          Option.getOrUndefined(M.get(room.peers, seat))?.send(msg)
        }
        return
      }
      const host = Option.getOrUndefined(M.get(room.peers, -1))
      if (/^color ([0-9]|1[01])$/.test(msg)) {
        const picked = room.colors.pick(id, ws.data.controller, Number(Str.slice(6)(msg)))
        if (Option.isSome(picked)) {
          broadcastColors(room)
        }
      } else if (/^(play|advance|retry|again)$/.test(msg)) {
        host?.send(msg + ' ' + id)
      } else if (/^[lrud]?b?$/.test(msg)) {
        host?.send('key ' + id + ' ' + msg)
      }
    },
    close(ws) {
      const { code, id } = ws.data
      const room = Option.getOrUndefined(M.get(rooms, code))
      if (room === undefined || Option.getOrUndefined(M.get(room.peers, id)) !== ws) {
        return
      }
      M.remove(room.peers, id)
      if (id === -1) {
        M.remove(rooms, code)
        for (const pad of M.values(room.peers)) {
          pad.close()
        }
      } else {
        const host = Option.getOrUndefined(M.get(room.peers, -1))
        if (host?.data.tv === true || id >= 2) {
          room.seats.hold(id, ws.data.controller)
        }
        room.colors.release(id)
        host?.send('leave ' + id + ' ' + ws.data.controller)
        broadcastColors(room)
      }
    },
  },
})
