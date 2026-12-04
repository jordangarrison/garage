import { assert, it } from '@effect/vitest'
import type { CalendarEvent } from '@garage/calendar'
import * as Arr from 'effect/Array'
import { describe } from 'vitest'

import {
  filterEventsByMembers,
  accentForToken,
  memberInitial,
  resolveEventMembers,
  toggleStringInList,
} from '../src/view-helpers.js'

const sampleEvents: ReadonlyArray<CalendarEvent> = [
  {
    id: 'ev-first',
    sourceId: 'local',
    externalId: null,
    recurringEventId: null,
    title: 'Practice',
    description: '',
    location: '',
    startAtMs: 1_000_000,
    endAtMs: 2_000_000,
    allDay: false,
    memberIds: ['first-member'],
  },
  {
    id: 'ev-second',
    sourceId: 'local',
    externalId: null,
    recurringEventId: null,
    title: 'Recital',
    description: '',
    location: '',
    startAtMs: 2_000_000,
    endAtMs: 3_000_000,
    allDay: false,
    memberIds: ['second-member'],
  },
  {
    id: 'ev-shared',
    sourceId: 'local',
    externalId: null,
    recurringEventId: null,
    title: 'Household Dinner',
    description: '',
    location: '',
    startAtMs: 3_000_000,
    endAtMs: 4_000_000,
    allDay: false,
    memberIds: [],
  },
]

describe('view-helpers', () => {
  it('maps color tokens to paper-and-studio pigments', () => {
    assert.strictEqual(accentForToken('blue').dot, 'var(--hub-blue-dot)')
    assert.strictEqual(accentForToken('green').dot, 'var(--hub-green-dot)')
    assert.strictEqual(accentForToken('terracotta').dot, 'var(--hub-terracotta-dot)')
    assert.strictEqual(accentForToken('amber').dot, 'var(--hub-ochre-dot)')
  })

  it('filters events by member selection while keeping unassigned household events visible', () => {
    assert.strictEqual(Arr.length(filterEventsByMembers({ events: sampleEvents, selectedMemberIds: [] })), 3)
    const filtered = filterEventsByMembers({ events: sampleEvents, selectedMemberIds: ['first-member'] })
    assert.deepStrictEqual(
      Arr.map(filtered, (event) => event.id),
      ['ev-first', 'ev-shared']
    )
  })

  it('toggles filter IDs and resolves event members', () => {
    assert.deepStrictEqual(toggleStringInList({ items: ['first'], target: 'second' }), ['first', 'second'])
    assert.deepStrictEqual(toggleStringInList({ items: ['first', 'second'], target: 'first' }), ['second'])

    const members = [
      { id: 'first-member', displayName: 'First Member', colorToken: 'blue' },
      { id: 'second-member', displayName: 'Second Member', colorToken: 'green' },
    ] as const
    assert.deepStrictEqual(
      Arr.map(sampleEvents, (event) => resolveEventMembers({ event, members })),
      [[members[0]], [members[1]], []]
    )
  })

  it('uses the first uppercase letter and falls back when there is no letter', () => {
    assert.strictEqual(memberInitial('  first member'), 'F')
    assert.strictEqual(memberInitial('e\u0301.'), 'E\u0301')
    assert.strictEqual(memberInitial('   '), '?')
    assert.strictEqual(memberInitial(''), '?')
  })
})
