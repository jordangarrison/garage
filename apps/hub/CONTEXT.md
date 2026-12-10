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

The `/settings` page owns the shared Garage palette, timezone, and household
members as well as Hub display and calendar integration settings. Other Garage
apps read the shared fields through `garage.suiteSettings`; Hub-specific
settings and feed items stay in `hub.bootstrap`.

MCP clients use Streamable HTTP at `POST /mcp`. The endpoint accepts the
stateless `2026-07-28` protocol and the session-based `2025-11-25`,
`2025-06-18`, and `2025-03-26` protocols. The root `.mcp.json` points a local
client at `http://127.0.0.1:3000/mcp`. It exposes Calendar, Checklist, and
read-only Household tools.
Calendar and Checklist mutations publish changes on the same bus as RPC, so
connected Wall Boards and other web clients can refresh.

`HUB_MCP_TOKEN` requires an `Authorization: Bearer <token>` header on `/mcp`
when set. Leave it unset only on trusted networks or for local development.
The other Hub routes do not authenticate callers. Bind to loopback by
default; put access controls in front of the Hub before exposing it to an
untrusted network.
