import { CalendarRepo, CalendarRpcGroup } from '@garage/calendar'
import type { CalendarEvent } from '@garage/calendar'
import { PlannerRepoError } from '@garage/planner'
import type { PlannerCalendarEvent } from '@garage/planner'
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Str from 'effect/String'

const toPlannerEvent = ({ id, title, startAtMs, endAtMs, allDay }: CalendarEvent): PlannerCalendarEvent => ({
  id,
  title,
  startMs: startAtMs,
  endMs: endAtMs,
  allDay,
})

const mapCalendarResult = (result: Effect.Effect<ReadonlyArray<CalendarEvent>, { readonly message: string }>) =>
  result.pipe(
    Effect.mapBoth({
      onSuccess: Arr.map(toPlannerEvent),
      onFailure: ({ message }) => PlannerRepoError.make({ message }),
    })
  )

export class CalendarEventReader extends Context.Service<
  CalendarEventReader,
  {
    readonly listUpcomingEvents: (range: {
      readonly startMs: number
      readonly endMs: number
    }) => Effect.Effect<ReadonlyArray<PlannerCalendarEvent>, PlannerRepoError>
  }
>()('@garage/planner-server/calendar-reader/CalendarEventReader') {
  static readonly fromLocalRepo = Layer.effect(
    this,
    Effect.map(CalendarRepo, (repo) => ({
      listUpcomingEvents: ({ startMs, endMs }) =>
        mapCalendarResult(repo.listEvents({ startAtMs: startMs, endAtMs: endMs })),
    }))
  )

  static fromRpcUrl(calendarUrl: URL) {
    const basePath = Str.replace(/\/+$/u, '')(calendarUrl.pathname)
    const url = `${calendarUrl.origin}${basePath}/rpc/http`
    const protocol = RpcClient.layerProtocolHttp({ url }).pipe(Layer.provide(RpcSerialization.layerNdjson))
    return Layer.effect(
      this,
      Effect.map(RpcClient.make(CalendarRpcGroup, { flatten: true }), (rpc) => ({
        listUpcomingEvents: ({ startMs, endMs }) =>
          mapCalendarResult(rpc('calendar.listEvents', { startAtMs: startMs, endAtMs: endMs })),
      }))
    ).pipe(Layer.provide(protocol))
  }
}
