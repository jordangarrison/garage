# Context Map

This map defines bounded-context ownership across Garage. Read every affected
row before editing.

| Context | Owned paths | Instructions | Domain context | Context ADRs | Relevant policy | Responsibility |
| --- | --- | --- | --- | --- | --- | --- |
| Repository Engineering | Root repository/tooling files, `.github/**`, `.vscode/**`, `.zed/**`, `docs/**`, `rules/**`, `rule-tests/**`, `scripts/**`, `tools/**` | `docs/repository-engineering/AGENTS.md` | `docs/repository-engineering/CONTEXT.md` | System-wide `docs/adr/` | `CONTRIBUTING.md`, `docs/reference/conventions.md`, `docs/guardrails/` | Own the shared harness: validation, static policy, builds, Nix, CI, and contributor/agent documentation. |
| App Switcher | `packages/app-switcher/**` | `packages/app-switcher/AGENTS.md` | `packages/app-switcher/CONTEXT.md` | — | `CONTRIBUTING.md` | Own the shared Garage app entry points and navigation disclosure. |
| Suite Theme | `packages/theme/**` | `packages/theme/AGENTS.md` | `packages/theme/CONTEXT.md` | — | `CONTRIBUTING.md` | Own shared color tokens, browser appearance, and the read-only Suite Settings contract. |
| Calendar | `packages/calendar/**` | `packages/calendar/AGENTS.md` | `packages/calendar/CONTEXT.md` | — | `CONTRIBUTING.md` | Own calendar sources, events, members, and day notes, including the SQLite repository and Google sync provider. |
| Checklists | `packages/checklists/**` | `packages/checklists/AGENTS.md` | `packages/checklists/CONTEXT.md` | — | `CONTRIBUTING.md` | Own recurring checklists, their ordered items, and saved checks by date. |
| Hub | `apps/hub/**` | `apps/hub/AGENTS.md` | `apps/hub/CONTEXT.md` | — | `CONTRIBUTING.md` | Own hub runtime configuration, storage, provider selection, HTTP routing, and the web app. |
| Planner | `packages/planner/**` | `packages/planner/AGENTS.md` | `packages/planner/CONTEXT.md` | — | `CONTRIBUTING.md` | Own life-project planning: projects, pieces, checklists, documents, time pockets, and cash-flow/leverage snapshots, including the SQLite repository and RPC contracts. |
| Planner App | `apps/planner/**` | `apps/planner/AGENTS.md` | `apps/planner/CONTEXT.md` | — | `CONTRIBUTING.md` | Own planner runtime configuration, storage, HTTP/RPC routing, live sync, and the web app. |
| Cube | `packages/cube/**` | `packages/cube/AGENTS.md` | `packages/cube/CONTEXT.md` | — | `CONTRIBUTING.md` | Own 2x2 Rubik's Cube math, beginner layer-by-layer coach, curriculum, drills, progress stats, and RPC contracts. |
| Cube App | `apps/cube/**` | `apps/cube/AGENTS.md` | `apps/cube/CONTEXT.md` | — | `CONTRIBUTING.md` | Own the 2x2 Cube Cloudflare Worker, Durable Object profile sync, interactive 3D web app, and Alchemy stack. |
| Burrow Crew | `apps/burrow-crew/**` | `apps/burrow-crew/AGENTS.md` | `apps/burrow-crew/CONTEXT.md` | — | `CONTRIBUTING.md` | Own the cooperative digging game and LAN controllers. |

`README.md` and `VISION.md` describe Garage's repository-wide purpose; they do
not create an additional bounded context. Generated output, dependency
directories, and untracked build residue are not first-party contexts.

## Changes spanning contexts

- Read every affected row before editing; one context's vocabulary and
  assumptions do not automatically apply to another.
- Root dependency, lock, TypeScript, Bun, or Nix artifact changes can affect all
  workspaces even though Repository Engineering owns those files.
- Cross-context decisions belong under `docs/adr/`; context-specific decisions
  belong near the owning context once needed.
- When adding a new independently owned project, update this map in the same
  change.
