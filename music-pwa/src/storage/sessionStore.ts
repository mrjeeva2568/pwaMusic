import type { RepeatMode } from '../player/transport'
import type { SaavnSong } from '../services/jiosaavn'

export interface PlaybackSession {
  queue: SaavnSong[]
  currentIndex: number | null
  position: number
  shuffle: boolean
  repeat: RepeatMode
  history: number[]
  shufflePlayed: number[]
  updatedAt: number
}

const POS_PREFIX = 'vybeon_pos_'

export function sessionKey(userId: string | null | undefined): string {
  return `playback_session_${userId || 'guest'}`
}

export function stripStreamUrls(songs: SaavnSong[]): SaavnSong[] {
  return songs.map((song) => {
    const { downloadUrl: _urls, ...rest } = song
    return rest
  })
}

export function saveQuickPosition(userId: string | null | undefined, position: number): void {
  if (typeof localStorage === 'undefined' || !Number.isFinite(position)) return
  try {
    localStorage.setItem(POS_PREFIX + (userId || 'guest'), String(Math.max(0, position)))
  } catch {
    // Ignore storage quota errors
  }
}

export function loadQuickPosition(userId: string | null | undefined): number {
  if (typeof localStorage === 'undefined') return 0
  try {
    const val = Number(localStorage.getItem(POS_PREFIX + (userId || 'guest')))
    return Number.isFinite(val) && val > 0 ? val : 0
  } catch {
    return 0
  }
}

export async function savePlaybackSession(
  userId: string | null | undefined,
  session: Omit<PlaybackSession, 'updatedAt'>,
  dbOverride?: { put: (store: 'settings', value: { key: string; value: PlaybackSession }) => Promise<unknown> },
): Promise<void> {
  const db = dbOverride ?? (await (await import('./library')).getDb())
  const payload: PlaybackSession = {
    ...session,
    queue: stripStreamUrls(session.queue),
    updatedAt: Date.now(),
  }
  await db.put('settings', { key: sessionKey(userId), value: payload })
  saveQuickPosition(userId, session.position)
}

export async function loadPlaybackSession(
  userId: string | null | undefined,
  dbOverride?: { get: (store: 'settings', key: string) => Promise<{ key: string; value: PlaybackSession } | undefined> },
): Promise<PlaybackSession | null> {
  const db = dbOverride ?? (await (await import('./library')).getDb())
  const record = (await db.get('settings', sessionKey(userId))) as { key: string; value: PlaybackSession } | undefined
  const data = record?.value
  if (!data || !Array.isArray(data.queue) || data.queue.length === 0) return null
  const quickPos = loadQuickPosition(userId)
  return {
    ...data,
    position: Math.max(data.position || 0, quickPos),
  }
}

export async function clearPlaybackSession(
  userId: string | null | undefined,
  dbOverride?: { delete: (store: 'settings', key: string) => Promise<unknown> },
): Promise<void> {
  const db = dbOverride ?? (await (await import('./library')).getDb())
  await db.delete('settings', sessionKey(userId))
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(POS_PREFIX + (userId || 'guest'))
    } catch {
      // Ignore
    }
  }
}
