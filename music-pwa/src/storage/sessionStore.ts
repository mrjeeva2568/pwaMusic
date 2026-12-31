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

export interface QuickPositionRecord {
  position: number
  updatedAt: number
  songId: string | null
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

export function saveQuickPosition(
  userId: string | null | undefined,
  position: number,
  songId: string | null = null,
  updatedAt = Date.now(),
): void {
  if (typeof localStorage === 'undefined' || !Number.isFinite(position)) return
  const record: QuickPositionRecord = {
    position: Math.max(0, position),
    updatedAt,
    songId,
  }
  try {
    localStorage.setItem(POS_PREFIX + (userId || 'guest'), JSON.stringify(record))
  } catch {
    // Ignore storage quota errors
  }
}

export function loadQuickPositionRecord(userId: string | null | undefined): QuickPositionRecord | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(POS_PREFIX + (userId || 'guest'))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'number') {
      return Number.isFinite(parsed) && parsed >= 0
        ? { position: parsed, updatedAt: 0, songId: null }
        : null
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      'position' in parsed &&
      typeof (parsed as QuickPositionRecord).position === 'number' &&
      Number.isFinite((parsed as QuickPositionRecord).position)
    ) {
      const rec = parsed as QuickPositionRecord
      return {
        position: Math.max(0, rec.position),
        updatedAt: typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0,
        songId: typeof rec.songId === 'string' ? rec.songId : null,
      }
    }
    return null
  } catch {
    return null
  }
}

export function loadQuickPosition(userId: string | null | undefined): number {
  return loadQuickPositionRecord(userId)?.position ?? 0
}

export async function savePlaybackSession(
  userId: string | null | undefined,
  session: Omit<PlaybackSession, 'updatedAt'>,
  dbOverride?: { put: (store: 'settings', value: { key: string; value: PlaybackSession }) => Promise<unknown> },
  now = Date.now(),
): Promise<void> {
  const db = dbOverride ?? (await (await import('./library')).getDb())
  const payload: PlaybackSession = {
    ...session,
    queue: stripStreamUrls(session.queue),
    updatedAt: now,
  }
  await db.put('settings', { key: sessionKey(userId), value: payload })
  const currentSongId =
    session.currentIndex !== null &&
    session.currentIndex >= 0 &&
    session.currentIndex < session.queue.length
      ? session.queue[session.currentIndex]?.id ?? null
      : null
  saveQuickPosition(userId, session.position, currentSongId, now)
}

export async function loadPlaybackSession(
  userId: string | null | undefined,
  dbOverride?: { get: (store: 'settings', key: string) => Promise<{ key: string; value: PlaybackSession } | undefined> },
): Promise<PlaybackSession | null> {
  const db = dbOverride ?? (await (await import('./library')).getDb())
  const record = (await db.get('settings', sessionKey(userId))) as { key: string; value: PlaybackSession } | undefined
  const data = record?.value
  if (!data || !Array.isArray(data.queue) || data.queue.length === 0) return null
  const currentSongId =
    data.currentIndex !== null &&
    data.currentIndex >= 0 &&
    data.currentIndex < data.queue.length
      ? data.queue[data.currentIndex]?.id ?? null
      : null
  const quick = loadQuickPositionRecord(userId)
  const quickMatchesSong = !quick?.songId || !currentSongId || quick.songId === currentSongId
  const sessionUpdatedAt = typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : 0
  const useQuick = Boolean(quick && quickMatchesSong && quick.updatedAt > sessionUpdatedAt)
  return {
    ...data,
    position: useQuick ? quick!.position : Math.max(0, data.position || 0),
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
