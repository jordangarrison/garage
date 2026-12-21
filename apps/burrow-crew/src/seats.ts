import * as Arr from 'effect/Array'
import type * as Option from 'effect/Option'

export function phoneSeat({ tv, occupied }: { tv: boolean; occupied: (id: number) => boolean }): Option.Option<number> {
  return Arr.findFirst(tv ? [0, 1, 2, 3, 4, 5, 6] : [2, 3, 4, 5, 6], (id) => !occupied(id))
}
