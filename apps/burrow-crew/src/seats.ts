import * as Arr from 'effect/Array'
import * as M from 'effect/MutableHashMap'
import * as Option from 'effect/Option'

export const maxPlayers = 12

export function phoneSeat({
  tv,
  occupied,
  preferred,
}: {
  preferred?: number
  tv: boolean
  occupied: (id: number) => boolean
}): Option.Option<number> {
  const start = tv ? 0 : 2
  const seats = Arr.makeBy(maxPlayers - start, (i) => start + i)
  return Arr.findFirst(
    preferred !== undefined && Arr.contains(seats, preferred) ? [preferred, ...seats] : seats,
    (id) => !occupied(id)
  )
}

// A disconnected phone keeps its number, but does not count toward a rescue.
export class ReservedSeats {
  private owners = M.empty<number, string>()

  hold(id: number, controller: string) {
    M.set(this.owners, id, controller)
  }

  release(id: number) {
    M.remove(this.owners, id)
  }

  available({
    controller,
    tv,
    occupied,
    preferred,
  }: {
    controller: string
    tv: boolean
    occupied: (id: number) => boolean
    preferred: number
  }) {
    for (const [id, owner] of this.owners) {
      if (owner === controller && (tv || id >= 2)) {
        return occupied(id) ? Option.none<number>() : Option.some(id)
      }
    }
    return phoneSeat({ tv, preferred, occupied: (id) => occupied(id) || M.has(this.owners, id) })
  }
}
