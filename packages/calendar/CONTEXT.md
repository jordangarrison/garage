# Calendar

A **source** supplies events. The built-in local source supports writes. Google sources are read-only imports; a sync cursor tracks the last complete import. Source configuration and cursors stay on the server, and the public source list exposes only display and sync-status fields.

An **event** uses epoch milliseconds and an exclusive end. For an all-day event, UTC midnight represents its calendar date, not an instant in a viewer's time zone. Render these dates in UTC; render timed events in the viewer's chosen zone. A **member** is a display label assigned to local events. Google imports do not associate attendees with members.

A **day note** belongs to a `YYYY-MM-DD` date, independently of its events. Saving it replaces the text and ink together. A stroke is an ordered list of points in the caller's canvas coordinates.

The app supplies SQLite, chooses whether to seed demo events, and either selects the disabled sync provider or supplies the Google provider with an HTTP client and a credential service. The SDK consumes access tokens; any OAuth refresh flow and refresh token storage belong at the app boundary. `TokenCipher` can encrypt the refresh token before the app stores it.
