import { PlannerRepo, PlannerRpcGroup, computeCalendarPockets, plannerRpcHandlersLayer } from '@garage/planner'
import { PlannerSuiteSettingsRpcGroup } from '@garage/theme/contracts'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Fn from 'effect/Function'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Stream from 'effect/Stream'

import { CalendarEventReader } from './calendar-reader.js'
import { PlannerChangeEvent, PlannerEventBus } from './events.js'

const PlannerSubscriptionGroup = RpcGroup.make(
  Rpc.make('planner.subscribe', { success: PlannerChangeEvent, stream: true })
)

export const PlannerServerRpcGroup = PlannerRpcGroup.merge(PlannerSubscriptionGroup).merge(PlannerSuiteSettingsRpcGroup)

const rpcOriginGuard = HttpRouter.middleware((next) =>
  Effect.gen(function* () {
    const { headers } = yield* HttpServerRequest.HttpServerRequest
    const { origin, host } = headers
    // Browsers send Origin on upgrades. Native clients may omit it. Proxies must preserve Host.
    if (origin !== undefined && (host === undefined || (origin !== `http://${host}` && origin !== `https://${host}`))) {
      return HttpServerResponse.empty({ status: 403 })
    }
    return yield* next
  })
).layer

const dayMs = 24 * 60 * 60 * 1000

const calendarSnapshotHandler = PlannerRpcGroup.toLayerHandler(
  'planner.getSnapshot',
  Effect.gen(function* () {
    const planner = yield* PlannerRepo
    const calendar = yield* CalendarEventReader

    return Effect.fn('planner.getCalendarSnapshot')(function* () {
      const snapshot = yield* planner.getSnapshot()
      const nowMs = yield* Clock.currentTimeMillis
      const events = yield* calendar.listUpcomingEvents({ startMs: nowMs - dayMs, endMs: nowMs + 7 * dayMs }).pipe(
        Effect.asSome,
        Effect.catchTag('PlannerRepoError', ({ message }) =>
          Effect.logWarning('Could not read calendar events', message).pipe(Effect.as(Option.none()))
        )
      )
      if (Option.isNone(events)) {
        return snapshot
      }
      // All-day ends are exclusive and encode a calendar date at UTC midnight.
      const localNow = DateTime.setZone(DateTime.makeUnsafe(nowMs), DateTime.zoneMakeLocal())
      const { year, month, day } = DateTime.toParts(localNow)
      const today = Date.UTC(year, month - 1, day)
      const calendarEvents = Fn.pipe(
        events.value,
        Arr.filter(({ allDay, endMs }) => endMs > (allDay ? today : nowMs)),
        Arr.sortWith(({ startMs }) => startMs, Order.Number)
      )
      const pockets = computeCalendarPockets({ nowMs, events: calendarEvents, projects: snapshot.projects })
      return { ...snapshot, pockets: pockets.length > 0 ? pockets : snapshot.pockets, calendarEvents }
    })
  })
)

export const plannerRpcRoutes = Layer.unwrap(
  Effect.map(PlannerEventBus, (bus) => {
    const handlers = Layer.mergeAll(
      plannerRpcHandlersLayer(() => bus.publish),
      calendarSnapshotHandler,
      PlannerSuiteSettingsRpcGroup.toLayer(
        Effect.map(CalendarEventReader, (reader) => ({
          'planner.suiteSettings': () => reader.suiteSettings,
        }))
      ),
      PlannerSubscriptionGroup.toLayer({
        'planner.subscribe': () => Stream.unwrap(bus.subscribe),
      })
    )

    return Layer.merge(
      RpcServer.layerHttp({ group: PlannerServerRpcGroup, path: '/rpc', protocol: 'websocket' }).pipe(
        Layer.provide(RpcSerialization.layerJson)
      ),
      RpcServer.layerHttp({ group: PlannerServerRpcGroup, path: '/rpc/http', protocol: 'http' }).pipe(
        Layer.provide(RpcSerialization.layerNdjson)
      )
    ).pipe(Layer.provide([handlers, rpcOriginGuard]))
  })
)
