import { openDB, type DBSchema } from 'idb'
import type { LibrarySong, UserPlaylist } from './library'

export type SyncEntity = 'favorite' | 'playlist'
export type SyncAction = 'upsert' | 'delete'

export interface SyncQueueItem {
  id: string
  userId: string
  entity: SyncEntity
  action: SyncAction
  entityId: string
  payload?: LibrarySong | UserPlaylist
  baseRevision?: number
  createdAt: number
}

export interface FavoriteTombstone {
  songId: string
  userId: string
  deletedAt: number
}

export interface PlaylistRevisionRecord {
  playlistId: string
  revision: number
  updatedAt: number
}

interface RaagaSyncMetaDB extends DBSchema {
  sync_queue: { key: string; value: SyncQueueItem }
  tombstones: { key: string; value: FavoriteTombstone }
  playlist_revisions: { key: string; value: PlaylistRevisionRecord }
}

let syncDbPromise: ReturnType<typeof openDB<RaagaSyncMetaDB>> | null = null

function getSyncDb() {
  if (!syncDbPromise) {
    syncDbPromise = openDB<RaagaSyncMetaDB>('raaga-sync-meta', 1, {
      upgrade(db) {
        db.createObjectStore('sync_queue', { keyPath: 'id' })
        db.createObjectStore('tombstones', { keyPath: 'songId' })
        db.createObjectStore('playlist_revisions', { keyPath: 'playlistId' })
      },
    })
  }
  return syncDbPromise
}

export function reassignGuestQueueItems(items: SyncQueueItem[], userId: string): SyncQueueItem[] {
  return items
    .filter((item) => item.userId === 'guest' || item.userId === userId)
    .map((item) => (item.userId === 'guest' ? { ...item, userId } : item))
}

export function mergePlaylistSongs(localSongs: LibrarySong[], cloudSongs: LibrarySong[]): LibrarySong[] {
  const seen = new Set<string>()
  const merged: LibrarySong[] = []
  for (const song of [...cloudSongs, ...localSongs]) {
    if (!song.id || seen.has(song.id)) continue
    seen.add(song.id)
    merged.push(song)
  }
  return merged
}

export async function enqueueSyncOperation(op: Omit<SyncQueueItem, 'id' | 'createdAt'>): Promise<SyncQueueItem> {
  const db = await getSyncDb()
  const item: SyncQueueItem = {
    ...op,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  }
  const tx = db.transaction('sync_queue', 'readwrite')
  const existing = await tx.store.getAll()
  for (const prev of existing) {
    if (prev.userId === item.userId && prev.entity === item.entity && prev.entityId === item.entityId) {
      await tx.store.delete(prev.id)
    }
  }
  await tx.store.put(item)
  await tx.done
  return item
}

export async function getPendingSyncOperations(userId: string): Promise<SyncQueueItem[]> {
  const db = await getSyncDb()
  const all = await db.getAll('sync_queue')
  return all
    .filter((item) => item.userId === userId)
    .sort((a, b) => a.createdAt - b.createdAt)
}

export async function migrateGuestQueueToUser(userId: string): Promise<void> {
  const db = await getSyncDb()
  const tx = db.transaction('sync_queue', 'readwrite')
  const all = await tx.store.getAll()
  for (const item of all) {
    if (item.userId === 'guest') {
      await tx.store.put({ ...item, userId })
    }
  }
  await tx.done
}

export async function removeSyncOperation(id: string): Promise<void> {
  const db = await getSyncDb()
  await db.delete('sync_queue', id)
}

export async function recordFavoriteTombstone(songId: string, userId: string): Promise<void> {
  const db = await getSyncDb()
  await db.put('tombstones', { songId, userId, deletedAt: Date.now() })
}

export async function clearFavoriteTombstone(songId: string): Promise<void> {
  const db = await getSyncDb()
  await db.delete('tombstones', songId)
}

export async function getFavoriteTombstones(userId: string): Promise<FavoriteTombstone[]> {
  const db = await getSyncDb()
  const all = await db.getAll('tombstones')
  return all.filter((item) => item.userId === 'guest' || item.userId === userId)
}

export async function getPlaylistRevision(playlistId: string): Promise<number | undefined> {
  const db = await getSyncDb()
  const record = await db.get('playlist_revisions', playlistId)
  return record?.revision
}

export async function setPlaylistRevision(playlistId: string, revision: number, updatedAt = Date.now()): Promise<void> {
  const db = await getSyncDb()
  await db.put('playlist_revisions', { playlistId, revision, updatedAt })
}
