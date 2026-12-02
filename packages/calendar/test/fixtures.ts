import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Layer from 'effect/Layer'

import { CalendarRepo } from '../src/index.js'
import type { CalendarEventWrite, GoogleSourceConfig } from '../src/index.js'

export const repoLayer = CalendarRepo.layer.pipe(
  Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto])
)

export const event = {
  title: 'Family breakfast',
  description: 'Bring fruit',
  location: 'Home',
  startAtMs: 100,
  endAtMs: 200,
  allDay: false,
  memberIds: ['alex'],
} satisfies CalendarEventWrite

export const source = {
  id: 'google-demo',
  name: 'Family',
  externalCalendarId: 'demo-calendar',
  isActive: true,
} satisfies GoogleSourceConfig
