export type RepeatMode = 'off' | 'all' | 'one'

export const RESTART_THRESHOLD_SECONDS = 3

export interface TransportSnapshot {
  queueLength: number
  currentIndex: number | null
  shuffle: boolean
  repeat: RepeatMode
  shufflePlayed: number[]
  history: number[]
}

export type TransportStep =
  | { type: 'none' }
  | { type: 'restart' }
  | { type: 'goto'; index: number; shufflePlayed: number[]; history: number[] }

export function previousShouldRestart(currentTime: number) {
  return Number.isFinite(currentTime) && currentTime > RESTART_THRESHOLD_SECONDS
}

export function planNext(snapshot: TransportSnapshot, random: () => number = Math.random): TransportStep {
  const current = snapshot.currentIndex
  if (!isQueueIndex(current, snapshot.queueLength)) return { type: 'none' }

  if (snapshot.shuffle) {
    const played = new Set(snapshot.shufflePlayed)
    played.add(current)
    let choices = openIndexes(snapshot.queueLength, played)
    let cycle = [...played]
    if (choices.length === 0) {
      if (snapshot.repeat !== 'all') return { type: 'none' }
      if (snapshot.queueLength === 1) return { type: 'restart' }
      cycle = [current]
      choices = openIndexes(snapshot.queueLength, new Set(cycle))
    }
    const index = choices[Math.floor(unitRandom(random()) * choices.length)]
    if (index === undefined) return { type: 'none' }
    return {
      type: 'goto',
      index,
      shufflePlayed: cycle.includes(index) ? cycle : [...cycle, index],
      history: [...snapshot.history, current],
    }
  }

  if (current < snapshot.queueLength - 1) {
    return { type: 'goto', index: current + 1, shufflePlayed: snapshot.shufflePlayed, history: snapshot.history }
  }
  if (snapshot.repeat === 'all') {
    return snapshot.queueLength === 1
      ? { type: 'restart' }
      : { type: 'goto', index: 0, shufflePlayed: snapshot.shufflePlayed, history: snapshot.history }
  }
  return { type: 'none' }
}

export function planPrevious(snapshot: TransportSnapshot): TransportStep {
  const current = snapshot.currentIndex
  if (!isQueueIndex(current, snapshot.queueLength)) return { type: 'none' }

  if (snapshot.shuffle && snapshot.history.length > 0) {
    const index = snapshot.history[snapshot.history.length - 1]
    if (!isQueueIndex(index, snapshot.queueLength)) return { type: 'none' }
    return {
      type: 'goto',
      index,
      shufflePlayed: snapshot.shufflePlayed.filter((value) => value !== current),
      history: snapshot.history.slice(0, -1),
    }
  }

  if (current > 0) {
    return { type: 'goto', index: current - 1, shufflePlayed: snapshot.shufflePlayed, history: snapshot.history }
  }
  if (snapshot.repeat === 'all') {
    return snapshot.queueLength === 1
      ? { type: 'restart' }
      : { type: 'goto', index: snapshot.queueLength - 1, shufflePlayed: snapshot.shufflePlayed, history: snapshot.history }
  }
  return { type: 'none' }
}

export function canAdvance(snapshot: TransportSnapshot) {
  return planNext(snapshot, () => 0).type !== 'none'
}

export function canRetreat(snapshot: TransportSnapshot) {
  return planPrevious(snapshot).type !== 'none'
}

export function remapIndexes(indexes: number[], removed: number) {
  if (!Number.isInteger(removed) || removed < 0) return indexes
  const next: number[] = []
  for (const value of indexes) {
    if (!Number.isInteger(value) || value === removed) continue
    next.push(value > removed ? value - 1 : value)
  }
  return next
}

export function appendQueueItem<T extends { id: string }>(queue: T[], song: T) {
  if (!song.id) return queue
  const last = queue[queue.length - 1]
  if (last?.id === song.id) return queue
  return [...queue, song]
}

function isQueueIndex(index: number | null, length: number): index is number {
  return index !== null && Number.isInteger(index) && index >= 0 && index < length
}

function openIndexes(length: number, played: Set<number>) {
  const choices: number[] = []
  for (let index = 0; index < length; index += 1) {
    if (!played.has(index)) choices.push(index)
  }
  return choices
}

function unitRandom(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 0
  if (value >= 1) return 0.999999
  return value
}
