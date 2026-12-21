import * as Option from 'effect/Option'
// HTTP room links lack Screen Wake Lock. Use a silent, inline status light there.
export function keepAwake(video: HTMLVideoElement): () => void {
  let active = true
  let pending = false
  let lock = Option.none<WakeLockSentinel>()
  function release() {
    video.pause()
    const current = Option.getOrUndefined(lock)
    lock = Option.none()
    current?.release().catch(() => undefined)
  }
  function acquire() {
    if (!active || document.hidden || pending || Option.isSome(lock)) {
      return
    }
    if (navigator.wakeLock === undefined) {
      if (video.paused) {
        video.play().catch(() => undefined)
      }
      return
    }
    pending = true
    navigator.wakeLock.request('screen').then(
      (sentinel) => {
        pending = false
        if (!active || document.hidden) {
          sentinel.release().catch(() => undefined)
          return
        }
        lock = Option.some(sentinel)
        sentinel.addEventListener(
          'release',
          () => {
            if (Option.getOrUndefined(lock) === sentinel) {
              lock = Option.none()
            }
          },
          { once: true }
        )
      },
      () => {
        pending = false
      }
    )
  }
  function visibility() {
    if (document.hidden) {
      release()
    } else {
      acquire()
    }
  }
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('pointerdown', acquire)
  window.addEventListener('pagehide', release)
  window.addEventListener('pageshow', acquire)
  acquire()
  return () => {
    active = false
    document.removeEventListener('visibilitychange', visibility)
    document.removeEventListener('pointerdown', acquire)
    window.removeEventListener('pagehide', release)
    window.removeEventListener('pageshow', acquire)
    release()
  }
}
