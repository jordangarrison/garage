import * as R from 'effect/Record'

type AdapterAddress = { family: string; internal: boolean; address: string }

export function phoneAddresses(interfaces: Partial<Record<string, ReadonlyArray<AdapterAddress>>>): string {
  let lan = ''
  let tail = ''
  for (const [name, addresses] of R.toEntries(interfaces)) {
    for (const entry of addresses ?? []) {
      if (entry.internal || entry.family !== 'IPv4') {
        continue
      }
      if (/^tailscale/i.test(name)) {
        tail = entry.address
      } else if (lan === '' && !/^(docker|br-|veth|tun|utun|wg)/.test(name)) {
        lan = entry.address
      }
    }
  }
  return lan + ' ' + tail
}
