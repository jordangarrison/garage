import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { keepAwake } from './awake'
import { captureGestures } from './gestures'
import { actionForGame, islandIcons, parseAction } from './hub'
import type { GameAction } from './hub'
import { colorHex, parseColors, playerColors } from './palette'
import { reconnect } from './session'
import { Thumbstick, toPadPoint } from './stick'
const el = (id: string) => document.getElementById(id) ?? document.body
function tryCapture(zone: HTMLElement, id: number): boolean {
  try {
    zone.setPointerCapture(id)
    return true
  } catch {
    return false
  }
}
function lockLandscape(): void {
  try {
    screen.orientation.lock('landscape').catch(() => undefined)
  } catch {
    // Portrait CSS rotation handles browsers without ScreenOrientation.lock.
  }
}
export function controller({ socket, join }: { socket: WebSocket; join: string }): void {
  const video = document.querySelector<HTMLVideoElement>('#awake')
  document.documentElement.classList.add('controller')
  lockLandscape()
  captureGestures(el('controls'))
  document.querySelector('main')?.remove()
  el('pad').hidden = false
  el('status').textContent = 'Joining…'
  const move = el('move')
  const pump = el('pump')
  const base = el('base')
  const knob = el('knob')
  const leave = el('leave')
  let stick = new Thumbstick(0, 0)
  let steering = -1
  let captured = false
  let rotated = false
  let bounds = move.getBoundingClientRect()
  let padWidth = move.clientWidth
  let padHeight = move.clientHeight
  const pumping = S.empty<number>()
  let sent = ''
  let leaving = false
  function measure() {
    rotated = window.matchMedia('(orientation: portrait)').matches
    bounds = move.getBoundingClientRect()
    padWidth = move.clientWidth || (rotated ? bounds.height : bounds.width)
    padHeight = move.clientHeight || (rotated ? bounds.width : bounds.height)
  }
  function stillCaptured(zone: HTMLElement, id: number): boolean {
    if (!captured) {
      return false
    }
    try {
      return zone.hasPointerCapture(id)
    } catch {
      return false
    }
  }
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
    const localX = Math.max(0, Math.min(padWidth, stick.x))
    const localY = Math.max(0, Math.min(padHeight, stick.y))
    base.style.transform = 'translate3d(' + localX + 'px,' + localY + 'px,0)'
    knob.style.transform = 'translate3d(' + stick.dx * 2.1 + 'px,' + stick.dy * 2.1 + 'px,0)'
    if (stick.direction === '') {
      delete base.dataset.dir
    } else {
      base.dataset.dir = stick.direction
    }
  }
  function releaseStick() {
    steering = -1
    captured = false
    stick = new Thumbstick(0, 0)
    base.style.removeProperty('transform')
    knob.style.removeProperty('transform')
    delete base.dataset.dir
    move.classList.remove('held')
  }
  move.onpointerdown = (e) => {
    if (steering !== -1) {
      if (!e.isPrimary && stillCaptured(move, steering)) {
        return
      }
      releaseStick()
    }
    lockLandscape()
    measure()
    const point = toPadPoint({ clientX: e.clientX, clientY: e.clientY, bounds, rotated })
    captured = tryCapture(move, e.pointerId)
    steering = e.pointerId
    stick = new Thumbstick(point.x, point.y)
    move.classList.add('held')
    position()
  }
  move.onpointermove = (e) => {
    if (e.pointerId !== steering) {
      return
    }
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      releaseStick()
      send()
      return
    }
    const point = toPadPoint({ clientX: e.clientX, clientY: e.clientY, bounds, rotated })
    stick.move(point.x, point.y)
    send()
    position()
  }
  pump.onpointerdown = (e) => {
    tryCapture(pump, e.pointerId)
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
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  function releaseIfNoTouches(e: TouchEvent) {
    if (e.touches.length === 0) {
      reset()
    }
  }
  window.addEventListener('touchend', releaseIfNoTouches)
  window.addEventListener('touchcancel', releaseIfNoTouches)
  function reset() {
    releaseStick()
    S.clear(pumping)
    send()
  }
  leave.onclick = () => {
    leaving = true
    reset()
    socket.close()
  }
  window.onblur = reset
  window.onpagehide = reset
  window.onresize = reset
  document.onvisibilitychange = reset
  const remote = el('remote')
  const result = el('result')
  const proceed = el('proceed')
  const retry = el('retry')
  const picker = el('picker')
  const swatches = el('swatches')
  const colorBtn = el('color-btn')
  const pickerDone = el('picker-done')
  retry.onclick = () => socket.send('retry')
  remote.onclick = () => socket.send('play')
  let session = ''
  let seat = -1
  let pickingColor = false
  let controlsBlocked = false
  let seatColors = M.empty<number, number>()
  let currentAction: GameAction = actionForGame('burrow')
  function syncVisibility() {
    el('controls').hidden = controlsBlocked || pickingColor
    picker.hidden = controlsBlocked || !pickingColor
    result.hidden = !controlsBlocked
  }
  function renderSwatches() {
    const myColor = Option.getOrElse(M.get(seatColors, seat), () => (seat >= 0 ? seat % playerColors.length : 0))
    el('pad').style.setProperty('--player', colorHex(myColor))
    const takenByOther = S.empty<number>()
    for (const [otherSeat, colorId] of seatColors) {
      if (otherSeat !== seat) {
        S.add(takenByOther, colorId)
      }
    }
    swatches.replaceChildren()
    for (const swatch of playerColors) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'swatch' + (swatch.id === myColor ? ' selected' : '')
      btn.style.background = swatch.hex
      btn.setAttribute('aria-label', swatch.name)
      btn.disabled = S.has(takenByOther, swatch.id)
      btn.onclick = () => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send('color ' + swatch.id)
        }
      }
      swatches.append(btn)
    }
  }
  colorBtn.onclick = () => {
    pickingColor = !pickingColor
    if (pickingColor) {
      reset()
    }
    syncVisibility()
  }
  pickerDone.onclick = () => {
    pickingColor = false
    syncVisibility()
  }
  function applyAction(action: GameAction) {
    currentAction = action
    el('cap').textContent = action.label
    if (action.label === 'Use' || action.label === 'Pump') {
      el('cap').removeAttribute('data-icon')
    } else {
      el('cap').dataset.icon = islandIcons[action.label]
    }
    const hint = pump.querySelector('.hint')
    if (hint !== null) {
      hint.textContent = action.hint
    }
    pump.setAttribute('aria-label', action.hint)
  }
  socket.onmessage = (e) => {
    const raw = String(e.data)
    if (/^colors /.test(raw)) {
      seatColors = parseColors(Str.slice(7)(raw))
      renderSwatches()
      return
    }
    if (/^action /.test(raw)) {
      const parts = Str.split(raw, ' ')
      const parsed = parseAction(parts[2] ?? '')
      if (Option.isSome(parsed)) {
        applyAction(parsed.value)
      }
      return
    }
    if (/^menu /.test(raw)) {
      const parts = Str.split(raw, ' ')
      const life = parts[2] ?? '0'
      const label = Arr.join(Arr.drop(parts, 3), ' ')
      const waiting = life === '0' || life === 's'
      const status = waiting ? (life === 's' ? 'Safe!' : 'Out') : Str.repeat(Number(life))('♥')
      el('status').textContent = 'Player ' + (seat + 1) + ' · ' + (el('cap').hasAttribute('data-icon') ? '🏕️' : status)
      const lost = label === 'lost' || label === 'lastloss'
      const finished = lost || label === 'won' || label === 'final'
      const isSub = currentAction.label === 'Use'
      controlsBlocked = finished || waiting
      if (controlsBlocked && el('controls').hidden === false) {
        reset()
      }
      syncVisibility()
      retry.hidden = !lost
      retry.textContent = isSub ? 'Retry zone' : 'Retry mine'
      proceed.hidden = !finished || label === 'lastloss'
      proceed.textContent = label === 'final' ? 'Play again' : isSub ? 'Next zone' : 'Next mine'
      proceed.onclick = () => socket.send(label === 'final' ? 'again' : 'advance')
      el('outcome').textContent = lost
        ? isSub
          ? 'Hull breached!'
          : 'Out of hearts!'
        : label === 'final'
          ? 'Campaign complete!'
          : isSub
            ? 'Zone clear!'
            : 'Animal rescued!'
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
    const parts = Str.split(raw, ' ')
    const id = Number(parts[1])
    seat = id
    session = parts[2] ?? ''
    send()
    el('status').textContent = 'Player ' + (id + 1) + ' · Room ' + join
    colorBtn.hidden = false
    pickingColor = new URL(location.href).searchParams.get('session') === null
    renderSwatches()
    syncVisibility()
  }
  socket.onclose = () => {
    if (leaving) {
      return
    }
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
    picker.hidden = true
    colorBtn.hidden = true
    remote.hidden = true
    el('controls').hidden = true
  }
}
