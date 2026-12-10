# Garage App Switcher

The app registry lists the entry points to Garage apps on the shared PWA
origin. Each app still owns its own routes. Switcher links use native
navigation (`target="_top"`) so an app router cannot claim the next app's URL.
The Settings link goes to Hub's `/settings` route for suite-wide settings.

The switcher owns only disclosure state. Give each mounted instance a unique
panel ID. Import the shared stylesheet and set `--garage-switcher-*` properties
to match the host app's theme.
