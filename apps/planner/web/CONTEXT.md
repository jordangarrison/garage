# Planner web

Planner presents projects, pieces, money, time pockets, and linked documents.
The source of truth is the Planner snapshot. Writes and live change events
invalidate that snapshot; components do not maintain independent copies of work
state. The WebSocket endpoint is same-origin `rpc` under the web app's base
path (`/planner/rpc` on the shared Garage origin).

The URL owns screen, selected piece drawer, and selected document. The browser
stores only the theme preference. Quick capture is a draft until saved.
