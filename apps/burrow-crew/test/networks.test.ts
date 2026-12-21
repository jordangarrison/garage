import { expect, it } from 'vitest'

import { phoneAddresses } from '../src/networks'

const lan = { family: 'IPv4', internal: false, address: '192.0.2.1' }
const tail = { ...lan, address: '100.64.0.1' }

it('keeps Wi-Fi and Tailscale separate regardless of adapter order', () => {
  expect(phoneAddresses({ lo: [{ ...lan, internal: true }], docker0: [lan], tailscale0: [tail], wlan0: [lan] })).toBe(
    '192.0.2.1 100.64.0.1'
  )
})
it('keeps the correct room message fields when either connection drops', () => {
  expect(phoneAddresses({ tailscale0: [tail] })).toBe(' 100.64.0.1')
  expect(phoneAddresses({ wlan0: [lan] })).toBe('192.0.2.1 ')
  expect(phoneAddresses({})).toBe(' ')
})
