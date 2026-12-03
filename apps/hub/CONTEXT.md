# Garage Hub

The Hub brings a shared calendar, day notes, and read-only external items into
one web app. [Calendar](../../packages/calendar/CONTEXT.md) owns event, source,
member, and day-note semantics.

- **Bootstrap** is the first screen's shared metadata: display members, demo
  mode, and external feed items. Fetch calendar events by date range separately.
- **Demo mode** seeds synthetic calendar data at server startup and exposes
  synthetic display members. It uses the configured database; use a separate
  database to keep demo data apart from other data.
- An **external feed** supplies display-only items. It does not write calendar
  events or day notes. The default feed is empty.

The server owns runtime configuration, storage, provider selection, and HTTP
routing. The web app owns navigation and presentation. It uses the same-origin
`/rpc` WebSocket for data and live updates. Other clients can use NDJSON over
`POST /rpc/http`. The health check stays at `GET /api/hub/health`. Vite proxies
both route prefixes in development. A packaged Hub can serve the built web app
from the server.

The Hub does not authenticate callers. Bind to loopback by default; put access
controls in front of the Hub before exposing it to an untrusted network.
