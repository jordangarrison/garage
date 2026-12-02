# Effect Services, Layers, and Testability

Good Effect code in this repository makes ownership and requirements truthful.
Infrastructure stays visible at application boundaries, external adapters are
testable without a live system, and wiring tests prove the composition users
actually run. The goal is not maximal indirection.

## Default stance

- Services declare requirements; composition roots provide them.
- One adapter owns contact with each external system.
- Live adapter layers remain unsealed so canned infrastructure can drive them.
- Operations depend on the narrow API or policy service they actually use.
- Wiring is behavior: test at least one representative composed command or route.
- Add a service only when it represents a durable capability or policy seam.
  Prefer a named Effect-returning function for one-off behavior.

## Composition ownership

A deployed app's `main.ts` or `worker.ts` selects and composes domain,
configuration, platform, and server layers. Keep platform requirements visible
there rather than hiding HTTP clients, SQL drivers, filesystem, or process
services inside a domain layer. Choosing an implementation based on
configuration also belongs at this boundary; `Layer.unwrap` is appropriate when
selecting a layer effectfully.

Composing owned domain dependencies differs from sealing infrastructure.
`Layer.provide` or `Layer.provideMerge` may join services in the composition
root, while the underlying live adapter remains exported with its real
requirements.

## Testing strategy

Do not require every adapter to ship a broad exported test layer. Use the seam
that proves the behavior under test:

1. **Operation and service tests:** provide a local fake service layer for the
   narrow seam under test.
2. **Adapter tests:** run the real live adapter layer against canned
   infrastructure (in-memory HTTP client, temp filesystem, SQLite memory DB).
3. **Wiring tests:** compose the real app layer with canned edge infrastructure
   to prove dependency wiring end to end.
