# Calendar

A **source** supplies events. The built-in local source writes to SQLite. An active Google source writes to Google first, then updates the local copy. A sync cursor tracks the last complete pull. The public source list exposes display, member assignment, and sync status, but not remote calendar IDs, credentials, or cursors.

An **event** uses epoch milliseconds and an exclusive end. For an all-day event, UTC midnight represents its calendar date, not an instant in a viewer's time zone. Render these dates in UTC; render timed events in the viewer's chosen zone. A **member** is a display label assigned to local events. Google imports do not associate attendees with members.

Member assignments stay in Hub. A Google recurring series can supply the default
members for its occurrences. Assigning members to the whole series replaces all
current occurrence assignments; editing just one occurrence overrides that default.

A **day note** belongs to a `YYYY-MM-DD` date, independently of its events. Saving it replaces the text and ink together. A stroke is an ordered list of points in the caller's canvas coordinates.

The app supplies SQLite, chooses whether to seed demo events, and selects the Google provider or the disabled provider. The app owns the OAuth HTTP routes. The Calendar package exchanges codes and refreshes access tokens for the SDK. `TokenCipher` binds encrypted refresh tokens to their source IDs before the repository stores them. A source without an OAuth token can use a static access token if the app supplies one.
