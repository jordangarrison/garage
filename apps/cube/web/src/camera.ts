import { Command } from '@effect/ui'
import { ALL_COLORS, COLOR_NAMES, PaintColor, solvedCube } from '@garage/cube'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { assembleScan, faces, sampleFace, consensus, calibratedColor } from './scan.js'
import type { Reading, Reference } from './scan.js'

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
    const torch = document.querySelector<HTMLButtonElement>('#scan-torch')
    const palette = document.getElementById('scan-palette')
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
      torch === null ||
      palette === null ||
      cancel === null ||
      ctx === null
    ) {
      resume(Effect.succeed(null))
      return
    }
    canvas.width = canvas.height = size * 12
    const cells = Arr.makeBy(size * size, () => document.createElement('button'))
    grid.replaceChildren(...cells)
    grid.style.gridTemplateColumns = `repeat(${size},1fr)`
    grid.style.gridTemplateRows = `repeat(${size},1fr)`
    const captured: Array<ReadonlyArray<PaintColor>> = []
    let held: typeof ScanResult.Type = null
    let armed = false
    let closed = false
    let selected = -1
    let mismatch = false
    let frames: Array<ReadonlyArray<Reading>> = []
    let frozen: ReadonlyArray<Reading> = []
    let references: Array<Reference> = []
    let edits: Record<number, PaintColor> = {}
    const middle = Math.floor((size * size) / 2)
    const render = (colors: ReadonlyArray<PaintColor>) => {
      for (const [i, cell] of cells.entries()) {
        const color = colors[i] ?? '_'
        cell.disabled = held === null || mismatch || (i === middle && size % 2 === 1)
        cell.dataset.color = color === '_' ? '?' : color
        cell.setAttribute('aria-label', `Sticker ${i + 1}, ${color === '_' ? 'unknown' : COLOR_NAMES[color]}`)
        cell.setAttribute('aria-pressed', String(selected === i))
        cell.style.setProperty('--sample', color === '_' ? '#0009' : `var(--sticker-${color})`)
      }
    }
    const center = () => {
      const face = faces[captured.length] ?? faces[0]
      return size % 2 === 1 ? solvedCube(size)[face.index * size * size + Math.floor((size * size) / 2)] : undefined
    }
    const corrections = () => {
      const refs: Array<Reference> = []
      for (const [i, item] of frozen.entries()) {
        const color = edits[i]
        if (color !== undefined && color !== '_' && Math.max(...item.rgb) >= 45) {
          refs.push({ color, rgb: item.rgb })
        }
      }
      return refs
    }
    const review = () => {
      const refs = [...references, ...corrections()]
      held = Arr.map(frozen, (reading, i) => edits[i] ?? calibratedColor({ reading, refs }))
      render(held)
      palette.hidden = selected < 0
      const required = center()
      if (mismatch && required !== undefined) {
        status.textContent = `Is the center ${COLOR_NAMES[required]}? Confirm to calibrate similar stickers, or retake this face.`
        next.textContent = `Confirm ${COLOR_NAMES[required]} center`
        return
      }
      next.textContent = captured.length === 5 ? 'Review cube' : 'Next face'
      status.textContent =
        selected >= 0
          ? `Choose the color for sticker ${selected + 1}.`
          : Arr.contains(held, '_')
            ? 'Tap ? to set a color or fill it later. Check the other stickers too.'
            : 'Check the colors. Tap a sticker to correct similar shades.'
    }
    for (const [i, cell] of cells.entries()) {
      cell.onclick = () => {
        if (held === null || mismatch) {
          return
        }
        selected = selected === i ? -1 : i
        review()
      }
    }
    palette.replaceChildren(
      ...Arr.map(ALL_COLORS, (color) => {
        const button = document.createElement('button')
        button.textContent = color
        button.setAttribute('aria-label', COLOR_NAMES[color])
        button.style.background = `var(--sticker-${color})`
        button.onclick = () => {
          if (selected < 0) {
            return
          }
          edits[selected] = color
          selected = -1
          review()
        }
        return button
      })
    )
    const prepare = () => {
      held = null
      frames = []
      frozen = []
      mismatch = false
      selected = -1
      edits = {}
      palette.hidden = true
      torch.disabled = false
      render([])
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
      const readings = sampleFace({
        data: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
        size,
        refs: references,
      })
      const colors = Arr.map(readings, (item) => item.color)
      render(colors)
      const required = center()
      next.disabled = armed
      if (!armed) {
        status.textContent =
          required !== undefined && colors[middle] !== required
            ? 'Check the center. You can confirm its color after scanning.'
            : 'Align the grid, then tap Scan face and hold still.'
        return
      }
      frames.push(readings)
      status.textContent = 'Hold still…'
      if (frames.length < 5) {
        return
      }
      frozen = consensus(frames)
      mismatch = required !== undefined && frozen[middle]?.color !== required
      if (required !== undefined && !mismatch) {
        edits[middle] = required
      }
      grid.dataset.held = 'yes'
      next.disabled = false
      skip.hidden = true
      retry.hidden = false
      torch.disabled = true
      review()
    }
    const setupTorch = (track: MediaStreamTrack) => {
      const caps = track.getCapabilities?.()
      if (caps === undefined || !('torch' in caps) || caps.torch !== true) {
        return
      }
      torch.hidden = false
      torch.setAttribute('aria-pressed', 'false')
      torch.onclick = () => {
        const enabled = torch.getAttribute('aria-pressed') !== 'true'
        torch.disabled = true
        const constraint: MediaTrackConstraintSet & { torch: boolean } = { torch: enabled }
        void track
          .applyConstraints({ advanced: [constraint] })
          .then(() => {
            if (closed) {
              return
            }
            torch.setAttribute('aria-pressed', String(enabled))
            references = []
            frames = []
            torch.disabled = armed
          })
          .catch(() => {
            if (!closed) {
              torch.hidden = true
              hint.textContent += ' Light unavailable. Keep scanning in ambient light.'
            }
          })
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
      torch.hidden = true
      torch.onclick = null
      grid.replaceChildren()
      palette.replaceChildren()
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
        torch.disabled = true
        next.disabled = true
        next.textContent = 'Scanning…'
        retry.hidden = false
        return
      }
      if (mismatch) {
        const required = center()
        if (required !== undefined) {
          edits[middle] = required
        }
        mismatch = false
        review()
        return
      }
      references.push(...corrections())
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
      torch.hidden = true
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
            setupTorch(track)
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
