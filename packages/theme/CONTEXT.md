# Garage Suite Theme

The **device preference** selects light, dark, or the OS theme. A **shared
palette** overrides that choice unless the palette is System. Hub owns the
saved palette, time zone, and display members. Other apps read them through
Suite Settings. The browser caches only the palette for first paint and shares
both appearance choices across tabs on the same origin.

Apps map local design tokens to `--garage-*` and keep app-specific status
colors local. First paint applies the same appearance before app code starts.
Legacy app keys are read only when the shared preference is absent.
