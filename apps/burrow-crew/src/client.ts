import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'
import qr from 'qrcode-generator'

import { draw } from './art'
import { Mine, colors, stepMs } from './game'
import { captureGestures } from './gestures'
import { levels } from './levels'
import { Thumbstick } from './stick'
const el = (id: string) => document.getElementById(id) ?? document.body
const join = new URL(location.href).searchParams.get('join')
const endpoint = new URL('/room', location.href)
endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
if (join !== null) {
  endpoint.searchParams.set('join', join)
}
const socket = new WebSocket(endpoint)
function controller() {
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
  remote.onclick = () => socket.send('play')
  socket.onmessage = (e) => {
    if (/^menu /.test(String(e.data))) {
      const label = Str.slice(7)(String(e.data))
      remote.hidden = label === 'hide'
      remote.textContent = label
      return
    }
    const id = Number(Str.split(String(e.data), ' ')[1])
    send()
    el('status').textContent = 'Player ' + (id + 1) + ' · Room ' + join
    el('pad').style.setProperty('--player', colors[id] ?? 'white')
  }
  socket.onclose = () => {
    el('status').textContent = 'Room closed, full or unavailable'
    remote.hidden = true
    el('controls').hidden = true
  }
}
function host() {
  let m = new Mine()
  let paused = false
  let tv = false
  const phones = S.empty<number>()
  function leader() {
    return Math.min(...phones)
  }
  function emptyTv() {
    return tv && S.size(phones) === 0
  }
  const toggle = document.querySelector<HTMLButtonElement>('#tv')
  if (toggle !== null) {
    toggle.onclick = () => {
      socket.send('tv')
      document.documentElement.requestFullscreen?.().catch(() => undefined)
    }
  }
  el('exit-tv').onclick = () => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send('desktop')
    } else {
      setMode(false)
    }
    if (document.fullscreenElement !== null) {
      document.exitFullscreen().catch(() => undefined)
    }
  }
  function setMode(enabled: boolean) {
    tv = enabled
    document.body.classList.toggle('tv', tv)
    M.clear(held)
    for (const id of [0, 1]) {
      if (!S.has(phones, id)) {
        M.remove(pending, id)
        M.remove(m.players, id)
      }
    }
    if (!tv) {
      m.join(0)
      if (S.size(phones) > 0 && socket.readyState === WebSocket.OPEN) {
        socket.send('menu ' + leader() + ' hide')
      }
    }
    paint()
  }
  const c = document.querySelector('canvas')?.getContext('2d')
  const play = el('play')
  const held = M.empty<string, string>()
  const pending = M.empty<number, string>()
  function input(id: number, keys: string) {
    if (paused) {
      return
    }
    if (keys !== '') {
      M.set(pending, id, keys)
    }
    const refresh = m.stage === 'ready' || !M.has(m.players, id)
    m.input(id, keys)
    if (refresh) {
      paint()
    }
  }
  const step = stepMs
  let elapsed = 0
  let last = performance.now()
  function render() {
    if (c !== undefined && c !== null) {
      c.setTransform(3, 0, 0, 3, 0, 0)
      draw({ c, m, progress: m.stage === 'won' || m.stage === 'lost' ? 1 : elapsed / step })
    }
  }
  function boostSeconds() {
    return Math.ceil((m.powerTicks * stepMs) / 1000)
  }
  function lastMine() {
    return m.levelIndex === levels.length - 1
  }
  function paint() {
    render()
    el('score').textContent = Str.padStart(6, '0')(String(m.score))
    el('hearts').textContent = Str.repeat(m.hearts)('♥ ')
    el('level').textContent = m.level.name
    el('number').textContent = m.levelIndex + 1 + ' / ' + levels.length
    const animal = m.level.animal
    const power = m.powerTicks > 0 ? '⚡ Double pump · ' + boostSeconds() + 's · ' : ''
    el('goal').textContent = paused
      ? 'Game paused'
      : {
          ready:
            m.levelIndex === 0
              ? 'Move to dig. Hold Space or Enter to pump!'
              : 'Clear the mine to rescue the ' + animal + '!',
          dig:
            power +
            m.slimes.length +
            ' left' +
            (m.powerTicks > 0 ? '' : m.powerAvailable ? ' · Grab ⚡ for double pump!' : ' · Team up on purple!'),
          rescue: power + 'Dig to the ' + animal + '!',
          won: lastMine()
            ? 'All ' + levels.length + ' animals rescued!'
            : 'You saved the ' + animal + '! Up next · ' + levels[m.levelIndex + 1]?.name,
          lost: 'Out of hearts! Try this mine again.',
        }[m.stage]
    play.textContent = paused
      ? 'Resume'
      : {
          ready: m.levelIndex === 0 ? 'Start game' : 'Start mine',
          dig: 'Pause',
          rescue: 'Pause',
          lost: 'Retry mine',
          won: lastMine() ? 'Play again' : 'Next mine',
        }[m.stage]
    play.toggleAttribute('disabled', emptyTv())
    if (emptyTv()) {
      el('goal').textContent = 'Scan the code to join with your phone'
      el('lead').textContent = 'Up to 7 phones'
    } else if (tv) {
      el('lead').textContent = 'Player ' + (leader() + 1) + ' controls the game'
      if (socket.readyState === WebSocket.OPEN) {
        socket.send('menu ' + leader() + ' ' + play.textContent)
      }
    }
    el('crew').replaceChildren()
    for (const id of M.keys(m.players)) {
      const tag = document.createElement('b')
      tag.style.background = colors[id] ?? 'white'
      tag.textContent = String(id + 1)
      el('crew').append(tag)
    }
  }
  play.onclick = () => {
    if (m.stage === 'lost') {
      m.retryLevel()
    } else if (m.stage === 'won' && !lastMine()) {
      m.nextLevel()
    } else if (m.stage === 'won') {
      const previous = m
      m = new Mine()
      if (tv) {
        M.clear(m.players)
      }
      for (const id of M.keys(previous.players)) {
        m.join(id)
      }
    } else if (m.stage === 'ready') {
      m.stage = 'dig'
    } else {
      paused = !paused
    }
    M.clear(held)
    M.clear(pending)
    for (const p of M.values(m.players)) {
      p.keys = ''
      p.turn = 0
    }
    play.blur()
    paint()
  }
  const layout = M.fromIterable<string, string>([
    ['KeyW', '0u'],
    ['KeyS', '0d'],
    ['KeyA', '0l'],
    ['KeyD', '0r'],
    ['Space', '0b'],
    ['ArrowUp', '1u'],
    ['ArrowDown', '1d'],
    ['ArrowLeft', '1l'],
    ['ArrowRight', '1r'],
    ['Enter', '1b'],
  ])
  function key(e: KeyboardEvent) {
    const binding = Option.getOrUndefined(M.get(layout, e.code))
    if (
      tv ||
      binding === undefined ||
      S.has(phones, Number(binding[0])) ||
      document.activeElement?.matches('input,button') === true
    ) {
      return
    }
    e.preventDefault()
    if (e.repeat) {
      return
    }
    if (e.type === 'keydown') {
      M.set(held, e.code, binding)
    } else {
      M.remove(held, e.code)
    }
    const id = Number(binding[0])
    const direction = Arr.filter([...M.values(held)], (k) => k[0] === binding[0] && k[1] !== 'b').at(-1)?.[1] ?? ''
    input(id, direction + (M.has(held, id === 0 ? 'Space' : 'Enter') ? 'b' : ''))
  }
  window.onkeydown = key
  window.onkeyup = key
  window.onblur = () => {
    M.clear(held)
    for (const id of [0, 1]) {
      if (S.has(phones, id)) {
        continue
      }
      const p = Option.getOrUndefined(M.get(m.players, id))
      if (p !== undefined) {
        p.keys = ''
        p.turn = 0
      }
    }
  }
  const form = document.querySelector('form')
  if (form !== null) {
    form.onsubmit = (e) => {
      e.preventDefault()
      location.search = '?join=' + document.querySelector('input')?.value
    }
  }
  let connection: 'auto' | 'wifi' | 'tailscale' = 'auto'
  function showRoom(room: string, lan: string, tail: string) {
    const link = new URL('/', location.href)
    const local = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(link.hostname)
    const openedViaTail = link.hostname === tail || Str.endsWith('.ts.net')(link.hostname)
    const wifi = local || openedViaTail ? lan : link.hostname
    const useTail = tail !== '' && ((connection === 'auto' ? openedViaTail : connection === 'tailscale') || wifi === '')
    el('networks').hidden = tail === '' || wifi === ''
    el('wifi').setAttribute('aria-pressed', String(!useTail))
    el('tailscale').setAttribute('aria-pressed', String(useTail))
    el('wifi').onclick = () => {
      connection = 'wifi'
      showRoom(room, lan, tail)
    }
    el('tailscale').onclick = () => {
      connection = 'tailscale'
      showRoom(room, lan, tail)
    }
    el('room').textContent = 'Room ' + room
    const address = useTail ? tail : wifi
    if (address === '') {
      el('qr').replaceChildren()
      el('url').removeAttribute('href')
      el('url').textContent = ''
      el('hint').textContent = 'Connect to Wi-Fi or Tailscale to add phones.'
      return
    }
    link.hostname = address
    link.searchParams.set('join', room)
    const code = qr(0, 'M')
    code.addData(link.href)
    code.make()
    const img = new Image()
    img.src = code.createDataURL(5, 16)
    img.alt = 'Scan to join room ' + room
    el('qr').replaceChildren(img)
    el('url').textContent = link.host
    el('url').setAttribute('href', link.href)
    el('hint').textContent = useTail
      ? 'On cellular, connect to the same Tailscale network and scan.'
      : 'Scan on the same Wi-Fi to join as a controller.'
  }
  socket.onmessage = (e) => {
    const [type, value = '', extra = '', tail = ''] = Str.split(String(e.data), ' ')
    const id = Number(value)
    if (type === 'room') {
      if (toggle !== null) {
        toggle.disabled = false
      }
      showRoom(value, extra, tail)
    }
    if (type === 'mode') {
      setMode(value === 'tv')
      return
    }
    if (type === 'play') {
      if (tv && id === leader()) {
        play.click()
      }
      return
    }
    if (type === 'join') {
      if (tv && S.size(phones) > 0 && id < leader()) {
        socket.send('menu ' + leader() + ' hide')
      }
      S.add(phones, id)
      m.join(id)
    }
    if (type === 'leave') {
      S.remove(phones, id)
      M.remove(m.players, id)
      M.remove(pending, id)
    }
    if (type === 'key') {
      input(id, extra)
      return
    }
    paint()
  }
  socket.onclose = () => {
    if (toggle !== null) {
      toggle.disabled = true
    }
    el('networks').hidden = true
    el('url').removeAttribute('href')
    el('url').textContent = ''
    el('hint').textContent = ''
    el('room').textContent = 'Offline · reload to reconnect'
    el('qr').replaceChildren()
  }
  paint()
  function advance() {
    const released = S.empty<number>()
    for (const [id, keys] of pending) {
      const p = Option.getOrUndefined(M.get(m.players, id))
      if (p?.keys === '') {
        S.add(released, id)
        p.keys = keys
      }
    }
    M.clear(pending)
    m.tick()
    for (const id of released) {
      m.input(id, '')
    }
  }
  function frame(now: number) {
    window.requestAnimationFrame(frame)
    const delta = Math.min(100, Math.max(0, now - last))
    last = now
    if (emptyTv() || paused || m.stage === 'ready' || m.stage === 'won' || m.stage === 'lost') {
      return
    }
    elapsed += delta
    const power = boostSeconds()
    const score = m.score
    const hearts = m.hearts
    const stage = m.stage
    while (elapsed >= step) {
      elapsed -= step
      advance()
    }
    if (power !== boostSeconds() || m.score !== score || m.hearts !== hearts || m.stage !== stage) {
      paint()
    } else {
      render()
    }
  }
  window.requestAnimationFrame(frame)
}
if (join === null) {
  host()
} else {
  controller()
}
