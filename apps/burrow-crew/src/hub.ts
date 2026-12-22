import * as Option from 'effect/Option'

export type GameId = 'burrow' | 'sub'
export type ActionLabel = 'Pump' | 'Use'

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

export const games: readonly [GameInfo, GameInfo] = [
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
]

export function isGameId(value: string): value is GameId {
  return value === 'burrow' || value === 'sub'
}

export function getGame(id: GameId): GameInfo {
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
  return Option.none()
}

export function nextGame(id: GameId): GameId {
  return id === 'burrow' ? 'sub' : 'burrow'
}
