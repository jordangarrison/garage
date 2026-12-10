# Garage Planner

Planner brings projects, documents, time pockets, and spending estimates into one
web app. The [Planner package](../../packages/planner/CONTEXT.md) owns their
semantics and the SQLite repository. The server owns runtime configuration and
HTTP routing. The web app owns navigation and presentation.

The server exposes health at `GET /api/planner/health`, RPC over WebSocket at
`/rpc`, and RPC over NDJSON at `POST /rpc/http`. Successful writes notify
`planner.subscribe` clients to refresh their snapshot. When configured with
`PLANNER_WEB_DIST`, the server serves the built web app without replacing API or
RPC errors with the app shell.

Each snapshot reads upcoming events through `@garage/calendar` and uses them to
find open time pockets. If no open pockets are found, the snapshot keeps the
stored pockets. Set `CALENDAR_URL` to a Calendar backend's base URL, such as
`http://127.0.0.1:3000` for Hub. Planner calls `calendar.listEvents` from
`CalendarRpcGroup` over NDJSON at `POST /rpc/http`, under any base path in the
URL. If the calendar read fails, Planner logs a warning and returns the stored
snapshot without live pockets.

With `CALENDAR_URL`, Planner also reads `garage.suiteSettings` from the same
endpoint. The web app reads the palette and household display members through
`planner.suiteSettings`. An unavailable service or standalone Planner leaves
any cached palette in place, uses the system theme if there is no cache, and
shows no household members on startup.

Without `CALENDAR_URL`, set `CALENDAR_DATABASE_PATH` to use a separate SQLite
file, such as Hub's database. If neither is set, Calendar shares Planner's
SQLite file. Planner does not sync calendar sources itself.

Demo mode is on by default. It seeds synthetic projects when there are no
projects and seeds synthetic calendar events only when both `CALENDAR_URL` and
`CALENDAR_DATABASE_PATH` are unset. Use a separate SQLite file for demo data. The server binds to loopback
by default. It does not authenticate clients; add access controls before
exposing it to an untrusted network.
