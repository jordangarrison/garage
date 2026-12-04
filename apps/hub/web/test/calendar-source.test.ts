import { assert, it } from '@effect/vitest'
import { localSourceId } from '@garage/calendar'
import type { CalendarSourceSummary } from '@garage/calendar'
import * as Option from 'effect/Option'
import { describe } from 'vitest'

import {
  accentForSource,
  calendarSourceEditLabel,
  calendarSourceEditLabelForId,
  calendarSourceOptionLabel,
  calendarSourceOptionLabelForId,
  calendarSourceSaveHint,
  resolveTargetCalendarId,
} from '../src/calendar-source.js'

const source = (
  fields: Pick<CalendarSourceSummary, 'id' | 'name' | 'provider'> & Partial<CalendarSourceSummary>
): CalendarSourceSummary => ({
  lastSyncAt: null,
  isActive: true,
  ownerMemberId: null,
  colorToken: 'blue',
  ...fields,
})

const local = source({ id: localSourceId, name: 'Local', provider: 'local' })
const paused = source({ id: 'paused', name: 'Old Calendar', provider: 'google', isActive: false })
const family = source({ id: 'family', name: 'Family Calendar', provider: 'google' })
const work = source({ id: 'work', name: 'Work', provider: 'google' })
const sources = [local, paused, family, work]

it('uses the chosen source color, even after pausing a calendar, and falls back to slate blue', () => {
  const google = { ...paused, colorToken: 'ochre' }
  const local = { ...source({ id: localSourceId, name: 'Local', provider: 'local' }), colorToken: 'plum' }
  const sources = [google, local]
  assert.strictEqual(accentForSource({ sourceId: google.id, sources }).dot, 'var(--hub-ochre-dot)')
  assert.strictEqual(accentForSource({ sourceId: local.id, sources }).dot, 'var(--hub-plum-dot)')
  assert.strictEqual(accentForSource({ sourceId: 'missing', sources }).dot, 'var(--hub-blue-dot)')
})

describe('resolveTargetCalendarId', () => {
  it('prefers the first active Google calendar over Local', () => {
    assert.strictEqual(resolveTargetCalendarId({ selected: Option.none(), sources }), family.id)
  })

  it('falls back to Local when no Google calendar is active', () => {
    assert.strictEqual(resolveTargetCalendarId({ selected: Option.none(), sources: [local, paused] }), localSourceId)
    assert.strictEqual(resolveTargetCalendarId({ selected: Option.none(), sources: [] }), localSourceId)
  })

  it('keeps an explicit calendar choice', () => {
    assert.strictEqual(resolveTargetCalendarId({ selected: Option.some(localSourceId), sources }), localSourceId)
    assert.strictEqual(resolveTargetCalendarId({ selected: Option.some(work.id), sources }), work.id)
    assert.strictEqual(resolveTargetCalendarId({ selected: Option.some(paused.id), sources }), paused.id)
  })
})

describe('calendar source labels', () => {
  it('formats Google and Local calendars for the selector and for an existing event', () => {
    assert.strictEqual(calendarSourceOptionLabel(family), 'Google · Family Calendar')
    assert.strictEqual(calendarSourceOptionLabel(local), 'Local · On this Hub')
    assert.strictEqual(calendarSourceEditLabel(family), 'Google · Family Calendar (two-way sync)')
    assert.strictEqual(calendarSourceEditLabel(local), 'Local · On this Hub')
    assert.strictEqual(calendarSourceOptionLabelForId({ sourceId: family.id, sources }), 'Google · Family Calendar')
    assert.strictEqual(
      calendarSourceEditLabelForId({ sourceId: family.id, sources }),
      'Google · Family Calendar (two-way sync)'
    )
    assert.strictEqual(calendarSourceOptionLabelForId({ sourceId: 'missing', sources }), 'Unknown calendar')
  })

  it('says whether the selected calendar syncs to Google', () => {
    assert.strictEqual(calendarSourceSaveHint({ sourceId: family.id, sources }), 'Syncs to Google Calendar')
    assert.strictEqual(calendarSourceSaveHint({ sourceId: localSourceId, sources }), 'Saved only on this Hub')
    assert.strictEqual(calendarSourceSaveHint({ sourceId: localSourceId, sources: [] }), 'Saved only on this Hub')
  })
})
