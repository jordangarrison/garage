import { expect, it } from 'vitest'

import { Mine } from '../src/game'
import { restore } from '../src/session'

const session = '0123456789abcdef0123456789abcdef'
it('restores TV mode and the last completed rescue without repeating it', () => {
  const mine = new Mine()
  mine.score = 500
  mine.rescued = 1
  mine.stage = 'won'
  const saved = restore(session + ':tv:' + mine.checkpoint())
  expect(saved.tv).toBe(true)
  expect(saved.session).toBe(session)
  expect(saved.mine.stage).toBe('won')
  saved.mine.nextLevel()
  saved.mine.input(0, 'l')
  saved.mine.score += 50
  for (const [, player] of saved.mine.players) {
    player.hearts = 1
  }
  const resumed = restore(session + ':desktop:' + saved.mine.checkpoint())
  for (const [, player] of resumed.mine.players) {
    expect(player.hearts).toBe(3)
  }
  expect(resumed.tv).toBe(false)
  expect(resumed.mine).toMatchObject({ levelIndex: 1, score: 500, rescued: 1, stage: 'ready' })
})
it('discards invalid progress and starts a new room', () => {
  const saved = restore(session + ':tv:999:10:1:ready')
  expect(saved.session).not.toBe(session)
  expect(saved.mine.levelIndex).toBe(0)
})
