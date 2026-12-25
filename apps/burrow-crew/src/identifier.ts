import * as Str from 'effect/String'

export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let id = ''
  for (const byte of bytes) {
    id += Str.padStart(2, '0')(byte.toString(16))
  }
  return id
}
