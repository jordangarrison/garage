// Keep a thumb-sized floating radius so rolling around the pad stays smooth
// while long swipes still carry the center along for quick reversals.
const radius = 18
const engage = 9
const release = 4

export function toPadPoint({
  clientX,
  clientY,
  bounds,
  rotated,
}: {
  clientX: number
  clientY: number
  bounds: { left: number; top: number; right: number; bottom: number }
  rotated: boolean
}) {
  return rotated
    ? { x: clientY - bounds.top, y: bounds.right - clientX }
    : { x: clientX - bounds.left, y: clientY - bounds.top }
}

export class Thumbstick {
  x = 0
  y = 0
  dx = 0
  dy = 0
  direction = ''

  constructor(x: number, y: number) {
    this.x = x
    this.y = y
  }

  move(x: number, y: number) {
    const dx = x - this.x
    const dy = y - this.y
    const distance = Math.hypot(dx, dy)
    const scale = distance > radius ? radius / distance : 1
    this.dx = dx * scale
    this.dy = dy * scale
    this.x = x - this.dx
    this.y = y - this.dy

    if (distance < (this.direction === '' ? engage : release)) {
      this.direction = ''
      return
    }
    // Keep the current axis near diagonals to avoid unintended turns.
    const horizontal = Math.abs(dx) * (/^[lr]$/.test(this.direction) ? 1.12 : 1)
    const vertical = Math.abs(dy) * (/^[ud]$/.test(this.direction) ? 1.12 : 1)
    this.direction = horizontal > vertical ? (dx < 0 ? 'l' : 'r') : dy < 0 ? 'u' : 'd'
  }
}
