import { CalendarRepo, CalendarRpcGroup } from '@garage/calendar'
import type { CalendarEvent } from '@garage/calendar'
import { PlannerRepoError } from '@garage/planner'
import type { PlannerCalendarEvent } from '@garage/planner'
import { SuiteSettingsRpcGroup } from '@garage/theme/contracts'
import type { SuiteSettings } from '@garage/theme/contracts'
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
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

const RemoteCalendarRpcGroup = CalendarRpcGroup.merge(SuiteSettingsRpcGroup)

export class CalendarEventReader extends Context.Service<
  CalendarEventReader,
  {
    readonly suiteSettings: Effect.Effect<Option.Option<typeof SuiteSettings.Type>>
    readonly listUpcomingEvents: (range: {
      readonly startMs: number
      readonly endMs: number
    }) => Effect.Effect<ReadonlyArray<PlannerCalendarEvent>, PlannerRepoError>
  }
>()('@garage/planner-server/calendar-reader/CalendarEventReader') {
  static readonly fromLocalRepo = Layer.effect(
    this,
    Effect.map(CalendarRepo, (repo) => ({
      suiteSettings: Effect.succeedNone,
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
      Effect.gen(function* () {
        const rpc = yield* RpcClient.make(RemoteCalendarRpcGroup, { flatten: true })
        return {
          listUpcomingEvents: ({ startMs, endMs }: { readonly startMs: number; readonly endMs: number }) =>
            mapCalendarResult(rpc('calendar.listEvents', { startAtMs: startMs, endAtMs: endMs })),
          suiteSettings: rpc('garage.suiteSettings', undefined).pipe(
            Effect.timeout('3 seconds'),
            Effect.asSome,
            Effect.catch((error) =>
              Effect.logWarning('Could not read Garage Suite Settings', error).pipe(Effect.as(Option.none()))
            ),
            Effect.catchDefect((defect) =>
              Effect.logWarning('Could not read Garage Suite Settings', defect).pipe(Effect.as(Option.none()))
            )
          ),
        }
      })
    ).pipe(Layer.provide(protocol))
  }
}
