import { assert, it } from '@effect/vitest'

import { plannerBasePath, plannerSocketUrl } from '../src/base-path.js'

it.each([
  ['planner', '/planner/'],
  ['//tools/planner///', '/tools/planner/'],
  ['/', '/'],
  ['', '/'],
])('normalizes the Vite base %j to %s', (input, expected) => {
  assert.strictEqual(plannerBasePath(input), expected)
})

it.each([
  ['/planner/', 'https://garage.example', 'wss://garage.example/planner/rpc'],
  ['/', 'http://localhost:5174', 'ws://localhost:5174/rpc'],
  ['/tools/planner/', 'http://localhost:5174', 'ws://localhost:5174/tools/planner/rpc'],
])('connects to the same-origin WebSocket under %s', (base, origin, expected) => {
  assert.strictEqual(plannerSocketUrl({ base, origin }), expected)
})
