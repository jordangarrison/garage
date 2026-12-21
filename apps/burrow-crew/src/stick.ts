// Keep the steering distance independent of the on-screen pad size.
// At full travel, an 11 px sideways swipe clears the diagonal margin.
const radius = 8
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
    // Carry the base along on long swipes so reversing takes a short drag.
    const scale = distance > radius ? radius / distance : 1
    this.dx = dx * scale
    this.dy = dy * scale
    this.x = x - this.dx
    this.y = y - this.dy

    if (distance < (this.direction === '' ? 8 : 3)) {
      this.direction = ''
      return
    }
    // Keep the current axis near diagonals to avoid unintended turns.
    const horizontal = Math.abs(dx) * (/^[lr]$/.test(this.direction) ? 1.12 : 1)
    const vertical = Math.abs(dy) * (/^[ud]$/.test(this.direction) ? 1.12 : 1)
    this.direction = horizontal > vertical ? (dx < 0 ? 'l' : 'r') : dy < 0 ? 'u' : 'd'
  }
}
