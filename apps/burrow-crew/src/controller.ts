import * as S from 'effect/MutableHashSet'
import * as Str from 'effect/String'

import { keepAwake } from './awake'
import { colors } from './game'
import { captureGestures } from './gestures'
import { reconnect } from './session'
import { Thumbstick } from './stick'
const el = (id: string) => document.getElementById(id) ?? document.body
export function controller({ socket, join }: { socket: WebSocket; join: string }): void {
  const video = document.querySelector<HTMLVideoElement>('#awake')
  document.documentElement.classList.add('controller')
  captureGestures(el('controls'))
  document.querySelector('main')?.remove()
  el('pad').hidden = false
  el('status').textContent = 'Joining…'
  const move = el('move')
  const pump = el('pump')
  const base = el('base')
  const knob = el('knob')
  let stick = new Thumbstick(0, 0)
  let steering = -1
  const pumping = S.empty<number>()
  let sent = ''
  function send() {
    const active = S.size(pumping) > 0
    pump.classList.toggle('held', active)
    const keys = stick.direction + (active ? 'b' : '')
    if (socket.readyState === WebSocket.OPEN && sent !== keys) {
      socket.send(keys)
      sent = keys
    }
  }
  function position() {
    base.style.left = stick.x + 'px'
    base.style.top = stick.y + 'px'
    knob.style.transform = 'translate(' + stick.dx * 2 + 'px,' + stick.dy * 2 + 'px)'
  }
  function releaseStick() {
    steering = -1
    stick = new Thumbstick(0, 0)
    base.style.removeProperty('left')
    base.style.removeProperty('top')
    knob.style.removeProperty('transform')
    move.classList.remove('held')
  }
  let radius = 40
  move.onpointerdown = (e) => {
    if (steering !== -1) {
      return
    }
    move.setPointerCapture(e.pointerId)
    steering = e.pointerId
    stick = new Thumbstick(e.clientX, e.clientY)
    radius = Math.min(18, base.offsetWidth * 0.14)
    move.classList.add('held')
    position()
  }
  move.onpointermove = (e) => {
    if (e.pointerId !== steering) {
      return
    }
    stick.move(e.clientX, e.clientY, radius)
    position()
    send()
  }
  pump.onpointerdown = (e) => {
    pump.setPointerCapture(e.pointerId)
    S.add(pumping, e.pointerId)
    send()
  }
  function release(e: PointerEvent) {
    if (e.pointerId === steering) {
      releaseStick()
    }
    S.remove(pumping, e.pointerId)
    send()
  }
  for (const zone of [move, pump]) {
    zone.onpointerup = release
    zone.onpointercancel = release
    zone.onlostpointercapture = release
  }
  function reset() {
    releaseStick()
    S.clear(pumping)
    send()
  }
  window.onblur = reset
  window.onpagehide = reset
  window.onresize = reset
  document.onvisibilitychange = reset
  const remote = el('remote')
  const result = el('result')
  const proceed = el('proceed')
  const retry = el('retry')
  retry.onclick = () => socket.send('retry')
  remote.onclick = () => socket.send('play')
  let session = ''
  let seat = -1
  socket.onmessage = (e) => {
    if (/^menu /.test(String(e.data))) {
      const life = String(e.data)[7]
      const label = Str.slice(9)(String(e.data))
      const waiting = life === '0' || life === 's'
      const status = waiting ? (life === 's' ? 'Safe!' : 'Out') : Str.repeat(Number(life))('♥')
      el('status').textContent = 'Player ' + (seat + 1) + ' · ' + status
      const lost = label === 'lost' || label === 'lastloss'
      const finished = lost || label === 'won' || label === 'final'
      if ((finished || waiting) && el('controls').hidden === false) {
        reset()
      }
      el('controls').hidden = finished || waiting
      result.hidden = !finished && !waiting
      retry.hidden = !lost
      proceed.hidden = !finished || label === 'lastloss'
      proceed.textContent = label === 'final' ? 'Play again' : 'Next mine'
      proceed.onclick = () => socket.send(label === 'final' ? 'again' : 'advance')
      el('outcome').textContent = lost ? 'Out of hearts!' : label === 'final' ? 'Campaign complete!' : 'Animal rescued!'
      if (!finished && waiting) {
        el('outcome').textContent =
          life === 's' ? 'You made it! Cheer on your crew!' : 'Back next mine or with a heart!'
      }
      remote.hidden = finished || label === 'hide'
      remote.textContent = label
      return
    }
    if (video !== null) {
      socket.addEventListener('close', keepAwake(video), { once: true })
    }
    const parts = Str.split(String(e.data), ' ')
    const id = Number(parts[1])
    seat = id
    session = parts[2] ?? ''
    send()
    el('status').textContent = 'Player ' + (id + 1) + ' · Room ' + join
    el('pad').style.setProperty('--player', colors[id] ?? 'white')
  }
  socket.onclose = () => {
    const expired = () => {
      el('status').textContent = 'Room closed, full or unavailable'
    }
    if (session === '') {
      expired()
    } else {
      el('status').textContent = 'Reconnecting…'
      reconnect({
        path: '/resume?session=' + session,
        ready: (code) => location.replace('/?join=' + code + '&session=' + session + '&seat=' + seat),
        expired,
      })
    }
    result.hidden = true
    remote.hidden = true
    el('controls').hidden = true
  }
}
