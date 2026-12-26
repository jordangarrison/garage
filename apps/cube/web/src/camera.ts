import { Command } from '@effect/ui'
import { COLOR_NAMES, CubeState, PaintColor, solvedCube } from '@garage/cube'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { assembleScan, faces, readFace } from './scan.js'

const stop = (stream: MediaStream) => {
  for (const track of stream.getTracks()) {
    track.stop()
  }
}

const ScanResult = PaintColor.pipe(Schema.Array, Schema.NullOr)
const scan = (size: number) =>
  Effect.callback<typeof ScanResult.Type>((resume) => {
    const dialog = document.querySelector<HTMLDialogElement>('#scan')
    const video = document.querySelector<HTMLVideoElement>('#scan-video')
    const grid = document.getElementById('scan-grid')
    const title = document.getElementById('scan-title')
    const hint = document.getElementById('scan-hint')
    const status = document.getElementById('scan-status')
    const next = document.querySelector<HTMLButtonElement>('#scan-next')
    const skip = document.querySelector<HTMLButtonElement>('#scan-skip')
    const retry = document.querySelector<HTMLButtonElement>('#scan-retry')
    const cancel = document.getElementById('scan-close')
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (
      dialog === null ||
      video === null ||
      grid === null ||
      title === null ||
      hint === null ||
      status === null ||
      next === null ||
      skip === null ||
      retry === null ||
      cancel === null ||
      ctx === null
    ) {
      resume(Effect.succeed(null))
      return
    }
    canvas.width = canvas.height = size * 12
    const cells = Arr.makeBy(size * size, () => document.createElement('span'))
    grid.replaceChildren(...cells)
    grid.style.gridTemplateColumns = `repeat(${size},1fr)`
    grid.style.gridTemplateRows = `repeat(${size},1fr)`
    const captured: Array<ReadonlyArray<PaintColor>> = []
    let held: typeof ScanResult.Type = null
    let stable = 0
    let previous = ''
    let armed = false

    let closed = false
    const center = () => {
      const face = faces[captured.length] ?? faces[0]
      return size % 2 === 1 ? solvedCube(size)[face.index * size * size + Math.floor((size * size) / 2)] : undefined
    }
    const prepare = () => {
      held = null
      stable = 0
      armed = false
      grid.dataset.held = 'no'
      const face = faces[captured.length] ?? faces[0]
      title.textContent = `${captured.length + 1} / 6 · ${face.name}`
      const color = center()
      hint.textContent =
        (color !== undefined ? `${COLOR_NAMES[color]} center. ` : '') +
        (captured.length === 0 && color !== undefined
          ? 'Start with green facing the camera and yellow on top.'
          : face.hint)
      status.textContent = 'Align the grid, then tap Scan face and hold still.'
      next.textContent = 'Scan face'
      next.disabled = true
      skip.hidden = false
      retry.hidden = true
    }
    const sample = () => {
      if (video.srcObject === null || held !== null || video.readyState < 2 || video.paused) {
        return
      }
      const w = video.videoWidth
      const h = video.videoHeight
      const edge = Math.min(w, h) * 0.84
      ctx.drawImage(video, (w - edge) / 2, (h - edge) / 2, edge, edge, 0, 0, canvas.width, canvas.height)
      const colors = readFace({ data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, size })
      for (const [i, cell] of cells.entries()) {
        const color = colors[i]
        cell.dataset.color = color ?? '_'
        cell.style.setProperty('--sample', color === '_' ? '#0009' : `var(--sticker-${color})`)
      }
      const code = Arr.join(colors, '')
      const required = center()
      const wrong = required !== undefined && colors[Math.floor(colors.length / 2)] !== required
      next.disabled = wrong || Arr.contains(colors, '_') || armed
      if (wrong || Arr.contains(colors, '_')) {
        stable = 0
        status.textContent = wrong
          ? 'Check the center color and face orientation.'
          : 'Move closer or adjust the light until all stickers are clear.'
        return
      }
      if (!armed) {
        status.textContent = 'Align the grid, then tap Scan face and hold still.'
        return
      }
      stable = code === previous ? stable + 1 : 1
      previous = code
      status.textContent = 'Hold still…'
      if (stable >= 5 && Schema.is(CubeState)(colors)) {
        held = colors
        grid.dataset.held = 'yes'
        status.textContent = 'Captured. Check the colors before continuing.'
        next.textContent = captured.length === 5 ? 'Review cube' : 'Next face'
        next.disabled = false
        skip.hidden = true
        retry.hidden = false
      }
    }
    const timer = window.setInterval(sample, 140)
    const cleanup = () => {
      closed = true
      window.clearInterval(timer)
      if (video.srcObject !== null && 'getTracks' in video.srcObject) {
        stop(video.srcObject)
      }
      video.srcObject = null
      window.removeEventListener('pagehide', close)
      dialog.onclose = null
      dialog.onkeydown = null
      skip.onclick = next.onclick = retry.onclick = cancel.onclick = null
      dialog.close()
    }
    const finish = (result: typeof ScanResult.Type) => {
      cleanup()
      resume(Effect.succeed(result))
    }
    const close = () => finish(null)
    window.addEventListener('pagehide', close)
    dialog.onkeydown = (event) => event.stopPropagation()
    dialog.onclose = close
    cancel.onclick = close
    retry.onclick = prepare
    const advance = (face: ReadonlyArray<PaintColor>) => {
      captured.push(face)
      if (captured.length === faces.length) {
        finish(assembleScan(captured))
      } else {
        prepare()
      }
    }
    skip.onclick = () => {
      const fixed = center()
      advance(
        Arr.makeBy(size * size, (i) => (i === Math.floor((size * size) / 2) && fixed !== undefined ? fixed : '_'))
      )
    }
    next.onclick = () => {
      if (held === null) {
        armed = true
        next.disabled = true
        next.textContent = 'Scanning…'
        retry.hidden = false
        return
      }
      advance(held)
    }
    prepare()
    status.textContent = 'Waiting for camera access…'
    dialog.showModal()
    const unavailable = () => {
      if (closed) {
        return
      }
      if (video.srcObject !== null && 'getTracks' in video.srcObject) {
        stop(video.srcObject)
      }
      video.srcObject = null
      next.disabled = true
      retry.hidden = true
      skip.hidden = true
      status.textContent =
        'Camera unavailable. Allow camera access on HTTPS or localhost, or cancel and use Match My Cube.'
    }
    if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      unavailable()
    } else {
      void navigator.mediaDevices
        .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        .then((source) => {
          if (closed) {
            stop(source)
            return
          }

          video.srcObject = source
          for (const track of source.getVideoTracks()) {
            track.onended = unavailable
          }
          return video.play()
        })
        .catch(unavailable)
    }
    return Effect.sync(cleanup)
  })

export class ScanCube extends Command.Service<ScanCube>()('cube/ScanCube', {
  args: { size: Schema.Int },
  success: ScanResult,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ size }) => scan(size)))
}
