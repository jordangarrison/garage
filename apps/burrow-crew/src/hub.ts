import * as Option from 'effect/Option'
import * as Str from 'effect/String'

import { actions } from './island'
import type { Action } from './island'

export const islandIcons = {
  Wave: '👋',
  Craft: '🛠️',
  Cabin: '🏠',
  Fence: '🪵',
  Lamp: '🏮',
  Flowers: '🌻',
  Pack: '📦',
  Reel: '🐟',
  Feed: '🥕',
  Dive: '🤿',
  Sail: '⛵',
  Light: '💡',
  Ring: '🔔',
  Forge: '⚒️',
  Cut: '💎',
  Unearth: '⭐',
  Chop: '🪓',
  Mine: '⛏️',
  Pick: '🐚',
  Fish: '🎣',
  Build: '🌉',
  Pet: '🐶',
  Open: '🗝️',
  Roast: '🔥',
  Read: '📖',
  Plant: '🌱',
  Water: '💧',
  Dig: '🥕',
  Dock: '🔨',
  Cook: '🍲',
}
export type GameId = 'burrow' | 'sub' | 'island'
export type ActionLabel = 'Pump' | 'Use' | Action

export interface GameAction {
  readonly label: ActionLabel
  readonly hint: string
}

export interface GameInfo {
  readonly id: GameId
  readonly title: string
  readonly icon: string
  readonly description: string
  readonly action: GameAction
  readonly accent: string
  readonly startLabel: string
  readonly nextLabel: string
  readonly retryLabel: string
}

export const games: readonly [GameInfo, GameInfo, GameInfo] = [
  {
    id: 'burrow',
    title: 'Burrow Crew',
    icon: '⛏️',
    description: 'Dig tunnels, pump slimes, rescue animals!',
    action: { label: 'Pump', hint: 'Hold to pump' },
    accent: '#ffda56',
    startLabel: 'Start mine',
    nextLabel: 'Next mine',
    retryLabel: 'Retry mine',
  },
  {
    id: 'sub',
    title: 'Submarine Crew',
    icon: '🤿',
    description: 'Pilot one giant sub together: steer, shield, blast & repair!',
    action: { label: 'Use', hint: 'Hold at station' },
    accent: '#53edff',
    startLabel: 'Start zone',
    nextLabel: 'Next zone',
    retryLabel: 'Retry zone',
  },
  {
    id: 'island',
    title: 'Campfire Island',
    icon: '🏕️',
    description: 'Pip is lost at sea! Fix the lighthouse and bring the little penguin home.',
    action: { label: 'Wave', hint: 'Come look!' },
    accent: '#ace870',
    startLabel: 'Explore',
    nextLabel: 'Explore',
    retryLabel: 'Explore',
  },
]

export function isGameId(value: string): value is GameId {
  return value === 'burrow' || value === 'sub' || value === 'island'
}

export function getGame(id: GameId): GameInfo {
  if (id === 'island') {
    return games[2]
  }
  return id === 'sub' ? games[1] : games[0]
}

export function actionForGame(id: GameId): GameAction {
  return getGame(id).action
}

export function parseAction(label: string): Option.Option<GameAction> {
  if (label === 'Pump') {
    return Option.some(games[0].action)
  }
  if (label === 'Use') {
    return Option.some(games[1].action)
  }
  for (const action of actions) {
    if (action === label) {
      return Option.some({
        label: action,
        hint: action === 'Wave' ? 'Come look!' : 'Tap to ' + Str.toLowerCase(action),
      })
    }
  }
  return Option.none()
}

export function nextGame(id: GameId): GameId {
  if (id === 'sub') {
    return 'island'
  }
  return id === 'burrow' ? 'sub' : 'burrow'
}
