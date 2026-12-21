import * as Arr from 'effect/Array'
import type * as Option from 'effect/Option'

export function phoneSeat({
  tv,
  occupied,
  preferred,
}: {
  preferred?: number
  tv: boolean
  occupied: (id: number) => boolean
}): Option.Option<number> {
  const seats = tv ? [0, 1, 2, 3, 4, 5, 6] : [2, 3, 4, 5, 6]
  return Arr.findFirst(
    preferred !== undefined && Arr.contains(seats, preferred) ? [preferred, ...seats] : seats,
    (id) => !occupied(id)
  )
}
