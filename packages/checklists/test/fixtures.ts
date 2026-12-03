import * as SqliteClient from '@effect/sql-sqlite-bun/SqliteClient'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Layer from 'effect/Layer'

import { ChecklistRepo } from '../src/index.js'
import type { ChecklistWrite } from '../src/index.js'

export const repoLayer = ChecklistRepo.layer.pipe(
  Layer.provide([SqliteClient.layer({ filename: ':memory:' }), SecureRandom.layerWebCrypto])
)

export const checklist = {
  title: 'Evening Routine',
  subtitle: '',
  schedule: 'daily',
  pinnedToBoard: false,
  items: ['Read a book', 'Put away supplies'],
} satisfies ChecklistWrite
