# Checklists

A **checklist** is an ordered set of recurring items. Its schedule tells the
client to show weekdays or every day. Pinning makes the checklist eligible
for the board; it does not change its schedule or its checks.

An **item** has an ID and a label. Writes supply labels in display order.
Items with unchanged labels keep their IDs and checks, including when
reordered. When labels repeat, they match in previous display order.
Renaming an item removes the old item and its checks, then adds a new item.

A **check** records one item's checked or unchecked state on one calendar
date. A week starts on Monday and reads saved checks through Sunday,
regardless of schedule. A missing check is unchecked.

The app supplies SQLite and secure random. It can seed a generic checklist
in demo mode without overwriting edits or checks.
