import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as S from 'effect/MutableHashSet'
import * as Option from 'effect/Option'
import * as Str from 'effect/String'
import qr from 'qrcode-generator'

import { draw } from './art'
import { controller } from './controller'
import { Mine, stepMs } from './game'
import { actionForGame, games, getGame } from './hub'
import type { GameId } from './hub'
import { Island } from './island'
import { drawIsland } from './island-art'
import { levels } from './levels'
import { colorHex, parseColors, playerColors } from './palette'
import { maxPlayers } from './seats'
import { loadSession, reconnect, saveSession } from './session'
import { drawSub } from './sub-art'
import { Submarine, subLevels } from './sub-game'
const el = (id: string) => document.getElementById(id) ?? document.body
const join = new URL(location.href).searchParams.get('join')
const endpoint = new URL('/room', location.href)
endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
function host() {
  const saved = loadSession()
  const { session } = saved
  endpoint.searchParams.set('session', session)
  if (saved.tv) {
    endpoint.searchParams.set('tv', '1')
  }
  const socket = new WebSocket(endpoint)
  let m = saved.mine
  const s = new Submarine()
  const islandKey = 'campfire-island-v1'
  const island = new Island(
    Option.getOrElse(Option.liftThrowable(() => localStorage.getItem(islandKey) ?? '')(), () => '')
  )
  const labels = M.empty<number, string>()
  function saveIsland() {
    Option.liftThrowable(() => localStorage.setItem(islandKey, island.save()))()
  }
  window.addEventListener('pagehide', () => {
    if (activeGame === 'island') {
      saveIsland()
    }
  })
  let activeGame: GameId =
    Option.getOrUndefined(Option.liftThrowable(() => sessionStorage.getItem('island-active'))()) === 'yes'
      ? 'island'
      : 'burrow'
  let hubOpen = false
  let paused = false
  let tv = false
  const phones = S.empty<number>()
  const reserved = S.empty<number>()
  let seatColors = M.empty<number, number>()
  function playerColor(id: number): string {
    return colorHex(Option.getOrElse(M.get(seatColors, id), () => id % playerColors.length))
  }
  function leader() {
    return Math.min(...phones)
  }
  function emptyTv() {
    return tv && S.size(phones) === 0
  }
  function lastZone() {
    return s.levelIndex === subLevels.length - 1
  }
  function sendAction(id: number) {
    if (socket.readyState === WebSocket.OPEN) {
      const label = activeGame === 'island' ? island.action(id) : actionForGame(activeGame).label
      if (Option.getOrUndefined(M.get(labels, id)) !== label) {
        socket.send('action ' + id + ' ' + label)
        M.set(labels, id, label)
      }
    }
  }
  const hubCards = el('hub-cards')
  const cardButtons: Array<{
    readonly id: GameId
    readonly button: HTMLButtonElement
    readonly badge: HTMLSpanElement
  }> = []
  for (const game of games) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'game-card'
    button.dataset.game = game.id
    button.style.setProperty('--accent', game.accent)
    const icon = document.createElement('span')
    icon.className = 'card-icon'
    icon.textContent = game.icon
    const title = document.createElement('span')
    title.className = 'card-title'
    title.textContent = game.title
    const desc = document.createElement('span')
    desc.className = 'card-desc'
    desc.textContent = game.description
    const badge = document.createElement('span')
    badge.className = 'card-badge'
    button.append(icon, title, desc, badge)
    button.onclick = () => selectGame(game.id)
    hubCards.append(button)
    cardButtons.push({ id: game.id, button, badge })
  }
  function selectGame(next: GameId) {
    if (next !== activeGame) {
      activeGame = next
      Option.liftThrowable(() => sessionStorage.setItem('island-active', next === 'island' ? 'yes' : 'no'))()
      paused = false
      elapsed = 0
      if (!tv && !S.has(phones, 0)) {
        if (activeGame === 'sub' && !M.has(s.players, 0)) {
          s.join(0, false)
        } else if (activeGame === 'burrow' && !M.has(m.players, 0)) {
          m.join(0, false)
        }
      }
      for (const id of phones) {
        sendAction(id)
      }
      hubOpen = false
      resetInputs()
      return
    }
    hubOpen = false
    paint()
  }
  function toggleHub() {
    if (hubOpen) {
      hubOpen = false
    } else {
      const running =
        activeGame === 'island' ||
        (activeGame === 'sub' ? s.stage === 'play' : m.stage === 'dig' || m.stage === 'rescue')
      if (running) {
        paused = true
      }
      hubOpen = true
    }
    paint()
  }
  el('games-btn').onclick = toggleHub
  el('tv-games-btn').onclick = toggleHub
  el('hub-close').onclick = () => {
    hubOpen = false
    paint()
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
        M.remove(s.players, id)
        M.remove(island.players, id)
      }
    }
    if (!tv) {
      S.remove(reserved, 0)
      S.remove(reserved, 1)
      m.join(0, false)
      s.join(0, false)
      island.join(0)
    }
    paint()
  }
  const c = document.querySelector('canvas')?.getContext('2d')
  const play = el('play')
  const held = M.empty<string, string>()
  const pending = M.empty<number, string>()
  function input(id: number, keys: string) {
    if (paused || hubOpen) {
      return
    }
    if (keys !== '') {
      M.set(pending, id, keys)
    }
    if (activeGame === 'island') {
      const fresh = !M.has(island.players, id)
      island.input(id, keys)
      if (fresh) {
        paint()
      }
      return
    }
    if (activeGame === 'sub') {
      const refresh = s.stage === 'ready' || Option.getOrUndefined(M.get(s.players, id))?.active !== true
      s.input(id, keys)
      if (refresh) {
        paint()
      }
      return
    }
    const refresh = m.stage === 'ready' || Option.getOrUndefined(M.get(m.players, id))?.active !== true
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
      if (activeGame === 'island') {
        drawIsland({ c, island, progress: elapsed / step, colorFor: playerColor })
      } else if (activeGame === 'sub') {
        drawSub({
          c,
          s,
          progress: s.stage === 'won' || s.stage === 'lost' ? 1 : elapsed / step,
          colorFor: playerColor,
        })
      } else {
        draw({ c, m, progress: m.stage === 'won' || m.stage === 'lost' ? 1 : elapsed / step, colorFor: playerColor })
      }
    }
  }
  function boostSeconds() {
    return Math.ceil((m.powerTicks * stepMs) / 1000)
  }
  function lastMine() {
    return m.levelIndex === levels.length - 1
  }
  function rescueGoal() {
    const progress = m.safeCount + '/' + m.crewSize + ' safe'
    if (m.safeCount === 0) {
      return 'Everyone to the ' + m.level.animal + '! · ' + progress
    }
    const countdown = m.bonusCountdown > 0 ? ' · ' + m.bonusCountdown + 's' : ''
    return 'To the ' + m.level.animal + '! · ' + progress + ' · +' + m.rescueBonus + countdown
  }
  function renderCrewBadges(players: M.MutableHashMap<number, { active: boolean; hearts: number; safe: boolean }>) {
    el('crew').replaceChildren()
    for (const [id, player] of players) {
      if (activeGame === 'burrow' && !player.active && m.stage === 'rescue') {
        continue
      }
      const tag = document.createElement('b')
      tag.style.background = playerColor(id)
      tag.textContent = player.safe ? '✓' : player.hearts === 0 ? '×' : String(id + 1)
      el('crew').append(tag)
    }
    for (const id of reserved) {
      const button = document.createElement('button')
      button.textContent = 'Free P' + (id + 1)
      button.style.color = playerColor(id)
      button.title = 'Release disconnected Player ' + (id + 1) + ' for a new phone'
      button.onclick = () => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send('free ' + id)
        }
      }
      el('crew').append(button)
    }
  }
  function paintSub() {
    el('score').textContent = Str.padStart(6, '0')(String(s.score))
    const hearts = el('hearts')
    hearts.replaceChildren()
    const hullBadge = document.createElement('span')
    hullBadge.style.color = s.hull <= 1 ? '#ff6b6b' : '#53edff'
    hullBadge.textContent =
      s.hull === 0 ? 'HULL OUT' : 'HULL ' + Str.repeat(s.hull)('♥') + Str.repeat(Math.max(0, s.maxHull - s.hull))('♡')
    hearts.append(hullBadge)
    el('level').textContent = s.level.name
    el('number').textContent = s.levelIndex + 1 + ' / ' + subLevels.length
    el('goal').textContent = paused ? 'Game paused' : s.goalText()
    play.textContent = paused
      ? 'Resume'
      : {
          ready: s.levelIndex === 0 ? 'Start game' : 'Start zone',
          play: 'Pause',
          lost: 'Retry zone',
          won: lastZone() ? 'Play again' : 'Next zone',
        }[s.stage]
    play.toggleAttribute('disabled', emptyTv())
    el('skip').textContent = 'Next zone'
    el('skip').hidden = s.stage !== 'lost' || lastZone()
    if (emptyTv()) {
      el('goal').textContent = 'Scan the code to join with your phone'
      el('lead').textContent = 'Up to ' + maxPlayers + ' phones'
    } else if (tv) {
      el('lead').textContent = 'Player ' + (leader() + 1) + ' controls the game'
    }
    if (socket.readyState === WebSocket.OPEN) {
      const hullLife = Math.max(0, Math.min(9, s.hull))
      for (const id of phones) {
        let menu = tv && id === leader() ? play.textContent : 'hide'
        if (s.stage === 'lost') {
          menu = lastZone() ? 'lastloss' : 'lost'
        }
        if (s.stage === 'won') {
          menu = lastZone() ? 'final' : 'won'
        }
        socket.send('menu ' + id + ' ' + hullLife + ' ' + menu)
      }
    }
    renderCrewBadges(s.players)
  }
  function paint() {
    saveSession({ session, tv, mine: m })
    const info = getGame(activeGame)
    document.title = info.title
    document.body.classList.toggle('island', activeGame === 'island')
    el('title').textContent = info.title
    el('tv-title').textContent = info.title
    el('hub').hidden = !hubOpen
    el('games-btn').setAttribute('aria-expanded', String(hubOpen))
    el('tv-games-btn').setAttribute('aria-expanded', String(hubOpen))
    for (const card of cardButtons) {
      const current = card.id === activeGame
      card.button.classList.toggle('active', current)
      card.button.setAttribute('aria-pressed', String(current))
      card.badge.textContent = current ? 'Playing now' : 'Play!'
    }
    render()
    if (activeGame === 'island') {
      el('level').textContent = island.mission()
      el('number').textContent = '🏕️'
      el('hearts').textContent = '🪵 ' + island.wood + '   🪨 ' + island.stone + '   🐟 ' + island.fish
      el('score').textContent = '🥕 ' + island.carrots + ' 🐚 ' + island.shells
      el('goal').textContent = emptyTv() ? 'Scan to join' : paused ? 'Game paused' : island.goal()
      el('lead').textContent = emptyTv() ? 'Scan to join' : 'Player ' + (leader() + 1) + ' controls the game'
      el('skip').hidden = true
      play.textContent = paused ? 'Resume' : 'Pause'
      play.toggleAttribute('disabled', emptyTv())
      renderCrewBadges(island.players)
      if (socket.readyState === WebSocket.OPEN) {
        for (const id of phones) {
          sendAction(id)
          socket.send('menu ' + id + ' 1 ' + (tv && id === leader() ? play.textContent : 'hide'))
        }
      }
      return
    }
    if (activeGame === 'sub') {
      paintSub()
      return
    }
    el('score').textContent = Str.padStart(6, '0')(String(m.score))
    const hearts = el('hearts')
    hearts.replaceChildren()
    for (const [id, p] of m.players) {
      if (p.active || (!tv && id === 0 && m.crewSize === 0 && m.stage === 'ready')) {
        const badge = document.createElement('span')
        badge.style.color = playerColor(id)
        badge.textContent = id + 1 + ' ' + (p.safe ? '✓' : p.hearts === 0 ? 'OUT' : Str.repeat(p.hearts)('♥'))
        hearts.append(badge)
      }
    }
    el('level').textContent = m.level.name
    el('number').textContent = m.levelIndex + 1 + ' / ' + levels.length
    const animal = m.level.animal
    const power = m.powerTicks > 0 ? '⚡ Shield + pump · ' + boostSeconds() + 's · ' : ''
    el('goal').textContent = paused
      ? 'Game paused'
      : {
          ready: 'Orange hunts through tunnels. Dig up for safety!',
          dig: m.needsPartner
            ? 'Help! Pump the big purple slime together!'
            : m.heartVisible && m.powerTicks === 0
              ? 'Grab the heart on the grass! · ' + m.slimes.length + ' left'
              : power +
                m.slimes.length +
                ' left' +
                (m.crewSize > 1 && Arr.some(m.slimes, (slime) => slime.kind === 'tough')
                  ? ' · Two players pump purple together!'
                  : m.powerAvailable
                    ? ' · Grab ⚡ for shields!'
                    : ''),
          rescue: m.crewSize > 1 ? rescueGoal() : power + 'Dig to the ' + animal + '!',
          won: lastMine()
            ? 'Campaign complete! ' + m.rescued + ' animals rescued!'
            : 'You saved the ' + animal + '! Up next · ' + levels[m.levelIndex + 1]?.name,
          lost: 'Out of hearts!',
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
    el('skip').textContent = 'Next mine'
    el('skip').hidden = m.stage !== 'lost' || lastMine()
    if (emptyTv()) {
      el('goal').textContent = 'Scan the code to join with your phone'
      el('lead').textContent = 'Up to ' + maxPlayers + ' phones'
    } else if (tv) {
      el('lead').textContent = 'Player ' + (leader() + 1) + ' controls the game'
    }
    if (socket.readyState === WebSocket.OPEN) {
      for (const id of phones) {
        let menu = tv && id === leader() ? play.textContent : 'hide'
        if (m.stage === 'lost') {
          menu = lastMine() ? 'lastloss' : 'lost'
        }
        if (m.stage === 'won') {
          menu = lastMine() ? 'final' : 'won'
        }
        const player = Option.getOrUndefined(M.get(m.players, id))
        if (player !== undefined) {
          socket.send('menu ' + id + ' ' + (player.safe ? 's' : player.hearts) + ' ' + menu)
        }
      }
    }
    renderCrewBadges(m.players)
  }
  el('skip').onclick = () => {
    if (activeGame === 'sub') {
      if (s.stage !== 'lost' || lastZone()) {
        return
      }
      s.nextLevel()
      resetInputs()
      return
    }
    if (m.stage !== 'lost' || lastMine()) {
      return
    }
    m.nextLevel()
    resetInputs()
  }
  play.onclick = () => {
    if (hubOpen) {
      hubOpen = false
    }
    if (activeGame === 'island') {
      paused = !paused
      resetInputs()
      return
    }
    if (activeGame === 'sub') {
      if (s.stage === 'lost') {
        s.retryLevel()
      } else if (s.stage === 'won' && !lastZone()) {
        s.nextLevel()
      } else if (s.stage === 'won') {
        const previous: Array<readonly [number, boolean]> = []
        for (const [id, player] of s.players) {
          previous.push([id, player.active])
        }
        s.resetCampaign()
        for (const [id, active] of previous) {
          if (!M.has(s.players, id)) {
            s.join(id, active)
          }
        }
      } else if (s.stage === 'ready') {
        s.stage = 'play'
      } else {
        paused = !paused
      }
      resetInputs()
      return
    }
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
      for (const [id, player] of previous.players) {
        m.join(id, player.active)
      }
    } else if (m.stage === 'ready') {
      m.stage = 'dig'
    } else {
      paused = !paused
    }
    resetInputs()
  }
  function resetInputs() {
    M.clear(held)
    M.clear(pending)
    for (const [id, p] of m.players) {
      if (m.stage === 'ready' && !S.has(phones, id)) {
        p.active = false
      }
      p.keys = ''
      p.turn = 0
    }
    for (const [id, p] of s.players) {
      if (s.stage === 'ready' && !S.has(phones, id)) {
        p.active = false
      }
      p.keys = ''
      p.turn = 0
    }
    for (const p of M.values(island.players)) {
      p.keys = ''
      p.busy = false
      p.tap = false
      p.choosing = false
      p.casting = 0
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
      const cp = Option.getOrUndefined(M.get(island.players, id))
      if (cp !== undefined) {
        cp.keys = ''
        cp.busy = false
        cp.tap = false
        cp.choosing = false
        cp.casting = 0
      }
      const mp = Option.getOrUndefined(M.get(m.players, id))
      if (mp !== undefined) {
        mp.keys = ''
        mp.turn = 0
      }
      const sp = Option.getOrUndefined(M.get(s.players, id))
      if (sp !== undefined) {
        sp.keys = ''
        sp.turn = 0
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
    const raw = String(e.data)
    if (/^colors /.test(raw)) {
      seatColors = parseColors(Str.slice(7)(raw))
      paint()
      return
    }
    const [type, value = '', extra = '', tail = ''] = Str.split(raw, ' ')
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
    if (type === 'advance' || type === 'retry' || type === 'again') {
      if (activeGame === 'island' || !S.has(phones, id)) {
        return
      }
      const stage = activeGame === 'sub' ? s.stage : m.stage
      const atLast = activeGame === 'sub' ? lastZone() : lastMine()
      if (type === 'advance' && stage === 'lost') {
        el('skip').click()
      } else if (
        (type === 'retry' && stage === 'lost') ||
        (type === 'advance' && stage === 'won' && !atLast) ||
        (type === 'again' && stage === 'won' && atLast)
      ) {
        play.click()
      }
      return
    }
    if (type === 'play') {
      const stage = activeGame === 'sub' ? s.stage : m.stage
      if (tv && id === leader() && (activeGame === 'island' || hubOpen || (stage !== 'won' && stage !== 'lost'))) {
        play.click()
      }
      return
    }
    if (type === 'free' || type === 'join') {
      S.remove(reserved, id)
    }
    if (type === 'join') {
      S.add(phones, id)
      island.join(id)
      M.remove(labels, id)
      m.joinController(id, extra)
      s.joinController(id, extra)
      sendAction(id)
    }
    if (type === 'leave') {
      if (tv || id >= 2) {
        S.add(reserved, id)
      }
      S.remove(phones, id)
      M.remove(island.players, id)
      m.leaveController(id, extra)
      s.leaveController(id, extra)
      M.remove(pending, id)
    }
    if (type === 'key') {
      input(id, extra)
      return
    }
    paint()
  }
  socket.onclose = () => {
    paused = activeGame === 'sub' ? s.stage === 'play' : m.stage === 'dig' || m.stage === 'rescue'
    resetInputs()
    el('room').textContent = 'Reconnecting…'
    reconnect({
      path: '/health',
      ready: () => location.reload(),
      expired: () => {
        el('room').textContent = 'Offline · reload to reconnect'
      },
    })
    if (toggle !== null) {
      toggle.disabled = true
    }
    el('networks').hidden = true
    el('url').removeAttribute('href')
    el('url').textContent = ''
    el('hint').textContent = ''
    el('qr').replaceChildren()
  }
  setMode(saved.tv)
  function advance() {
    const released = S.empty<number>()
    if (activeGame === 'sub') {
      for (const [id, keys] of pending) {
        const p = Option.getOrUndefined(M.get(s.players, id))
        if (p?.keys === '') {
          S.add(released, id)
          p.keys = keys
        }
      }
      M.clear(pending)
      s.tick()
      for (const id of released) {
        s.input(id, '')
      }
      return
    }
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
    if (hubOpen || emptyTv() || paused) {
      return
    }
    if (activeGame === 'island') {
      elapsed += delta
      const revision = island.revision
      while (elapsed >= step) {
        elapsed -= step
        const released = S.empty<number>()
        for (const [id, keys] of pending) {
          const p = Option.getOrUndefined(M.get(island.players, id))
          if (p?.keys === '') {
            S.add(released, id)
            p.keys = keys
          }
        }
        island.tick()
        for (const id of released) {
          island.input(id, '')
        }
        M.clear(pending)
      }
      if (revision !== island.revision) {
        saveIsland()
        paint()
      } else {
        render()
        for (const id of phones) {
          sendAction(id)
        }
      }
      return
    }
    if (activeGame === 'sub') {
      if (s.stage === 'ready' || s.stage === 'won' || s.stage === 'lost') {
        return
      }
      elapsed += delta
      const score = s.score
      const hull = s.hull
      const stage = s.stage
      const goal = s.goalText()
      const levelIndex = s.levelIndex
      while (elapsed >= step) {
        elapsed -= step
        advance()
      }
      if (
        s.score !== score ||
        s.hull !== hull ||
        s.stage !== stage ||
        s.levelIndex !== levelIndex ||
        s.goalText() !== goal
      ) {
        paint()
      } else {
        render()
      }
      return
    }
    if (m.stage === 'ready' || m.stage === 'won' || m.stage === 'lost') {
      return
    }
    elapsed += delta
    const power = boostSeconds()
    const score = m.score
    const seconds = m.rescueSeconds
    const safe = m.safeCount
    const help = m.needsPartner
    const hearts = m.remainingHearts
    const stage = m.stage
    while (elapsed >= step) {
      elapsed -= step
      advance()
    }
    if (
      seconds !== m.rescueSeconds ||
      safe !== m.safeCount ||
      help !== m.needsPartner ||
      power !== boostSeconds() ||
      m.score !== score ||
      m.remainingHearts !== hearts ||
      m.stage !== stage
    ) {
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
  endpoint.searchParams.set('join', join)
  const resume = new URL(location.href).searchParams.get('session')
  if (resume !== null) {
    endpoint.searchParams.set('session', resume)
    endpoint.searchParams.set('seat', new URL(location.href).searchParams.get('seat') ?? '-1')
  }
  controller({ socket: new WebSocket(endpoint), join })
}
