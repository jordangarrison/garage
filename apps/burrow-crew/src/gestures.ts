function preventGesture(event: Event) {
  if (event.cancelable) {
    event.preventDefault()
  }
}

// Pointer events still drive the controls when native touch gestures are canceled.
export function captureGestures(controls: EventTarget): void {
  for (const type of [
    'touchstart',
    'touchmove',
    'gesturestart',
    'gesturechange',
    'gestureend',
    'contextmenu',
    'dragstart',
  ]) {
    controls.addEventListener(type, preventGesture, { passive: false })
  }
}
