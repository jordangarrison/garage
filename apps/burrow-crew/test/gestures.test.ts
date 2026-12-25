import { expect, it } from 'vitest'

import { captureGestures } from '../src/gestures'

it('blocks browser gestures on the controls while preserving pointer input and outside navigation', () => {
  const controls = new EventTarget()
  const outside = new EventTarget()
  captureGestures(controls)
  for (const type of [
    'touchstart',
    'touchmove',
    'gesturestart',
    'gesturechange',
    'gestureend',
    'contextmenu',
    'dragstart',
  ]) {
    expect(controls.dispatchEvent(new Event(type, { cancelable: true }))).toBe(false)
    expect(outside.dispatchEvent(new Event(type, { cancelable: true }))).toBe(true)
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    expect(controls.dispatchEvent(new Event(type, { cancelable: true }))).toBe(true)
  }
})
