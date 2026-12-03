import { assert, it } from '@effect/vitest'
import { demoMembers } from '@garage/calendar'
import type { CalendarEvent } from '@garage/calendar'
import * as Arr from 'effect/Array'
import { describe } from 'vitest'

import {
  filterEventsByMembers,
  memberAccentForToken,
  memberInitials,
  primaryAccentForEvent,
  resolveEventMembers,
  toggleStringInList,
} from '../src/view-helpers.js'

const sampleEvents: ReadonlyArray<CalendarEvent> = [
  {
    id: 'ev-alex',
    sourceId: 'local',
    externalId: null,
    title: 'Alex Practice',
    description: '',
    location: '',
    startAtMs: 1_000_000,
    endAtMs: 2_000_000,
    allDay: false,
    memberIds: ['alex'],
  },
  {
    id: 'ev-sam',
    sourceId: 'local',
    externalId: null,
    title: 'Sam Recital',
    description: '',
    location: '',
    startAtMs: 2_000_000,
    endAtMs: 3_000_000,
    allDay: false,
    memberIds: ['sam'],
  },
  {
    id: 'ev-shared',
    sourceId: 'local',
    externalId: null,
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
    assert.strictEqual(memberAccentForToken('blue').dot, 'var(--hub-blue-dot)')
    assert.strictEqual(memberAccentForToken('green').dot, 'var(--hub-green-dot)')
    assert.strictEqual(memberAccentForToken('terracotta').dot, 'var(--hub-terracotta-dot)')
    assert.strictEqual(memberAccentForToken('amber').dot, 'var(--hub-ochre-dot)')
  })

  it('filters events by member selection while keeping unassigned household events visible', () => {
    assert.strictEqual(Arr.length(filterEventsByMembers({ events: sampleEvents, selectedMemberIds: [] })), 3)
    const alexOnly = filterEventsByMembers({ events: sampleEvents, selectedMemberIds: ['alex'] })
    assert.deepStrictEqual(
      Arr.map(alexOnly, (event) => event.id),
      ['ev-alex', 'ev-shared']
    )
  })

  it('toggles filter IDs, resolves event members, and formats initials', () => {
    assert.deepStrictEqual(toggleStringInList({ items: ['alex'], target: 'sam' }), ['alex', 'sam'])
    assert.deepStrictEqual(toggleStringInList({ items: ['alex', 'sam'], target: 'alex' }), ['sam'])

    const firstEvent = sampleEvents[0]
    if (firstEvent !== undefined) {
      assert.deepStrictEqual(
        Arr.map(resolveEventMembers({ event: firstEvent, members: demoMembers }), (m) => m.displayName),
        ['Alex']
      )
      assert.strictEqual(primaryAccentForEvent({ event: firstEvent, members: demoMembers }).dot, 'var(--hub-blue-dot)')
    }

    assert.strictEqual(memberInitials('Alex Rivera'), 'AR')
    assert.strictEqual(memberInitials('Sam'), 'S')
    assert.strictEqual(memberInitials('   '), '?')
  })
})
