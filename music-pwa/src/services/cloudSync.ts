import { openDB } from 'idb'
import { loadLibrary, type LibrarySong, type UserPlaylist } from '../storage/library'
import {
  clearFavoriteTombstone,
  enqueueSyncOperation,
  getFavoriteTombstones,
  getPendingSyncOperations,
  getPlaylistRevision,
  mergePlaylistSongs,
  migrateGuestQueueToUser,
  recordFavoriteTombstone,
  removeSyncOperation,
  setPlaylistRevision,
  type SyncQueueItem,
} from '../storage/syncMeta'
import { supabase } from './supabase'

const MAX_CONFLICT_RETRIES = 3
let fallbackLock: Promise<unknown> = Promise.resolve()

async function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks) {
    return navigator.locks.request('raaga-cloud-sync', fn)
  }
  const next = fallbackLock.then(fn, fn)
  fallbackLock = next.catch(() => undefined)
  return next
}

interface CloudFavoriteRow {
  user_id: string
  song_id: string
  name: string
  language: string
  duration: number | null
  album_name: string
  album_id: string | null
  artists: string
  artwork: string
  updated_at: string
}

interface CloudPlaylistRow {
  id: string
  user_id: string
  name: string
  songs: LibrarySong[]
  revision: number
  created_at: string
  updated_at: string
  deleted_at: string | null
}

function toLibrarySongFromCloud(row: CloudFavoriteRow): LibrarySong {
  return {
    id: row.song_id,
    name: row.name,
    language: row.language,
    duration: row.duration,
    albumName: row.album_name,
    albumId: row.album_id,
    artists: row.artists,
    artwork: row.artwork,
  }
}

async function applyLocalFavorites(favorites: LibrarySong[]): Promise<void> {
  const db = await openDB('raaga-app-data', 1)
  const tx = db.transaction('favorites', 'readwrite')
  await tx.store.clear()
  for (const fav of favorites) {
    await tx.store.put(fav)
  }
  await tx.done
}

async function applyLocalPlaylists(playlists: UserPlaylist[]): Promise<void> {
  const db = await openDB('raaga-app-data', 1)
  const tx = db.transaction('playlists', 'readwrite')
  await tx.store.clear()
  for (const pl of playlists) {
    await tx.store.put(pl)
  }
  await tx.done
}

async function syncSingleOperation(userId: string, item: SyncQueueItem): Promise<string | null> {
  if (!supabase) return null

  if (item.entity === 'favorite') {
    if (item.action === 'delete') {
      const { error } = await supabase.rpc('raaga_delete_favorite', { p_song_id: item.entityId })
      if (error) throw error
      await clearFavoriteTombstone(item.entityId)
      return null
    }
    const song = item.payload as LibrarySong | undefined
    if (!song) return null
    const { error } = await supabase.rpc('raaga_upsert_favorite', {
      p_song_id: song.id,
      p_name: song.name,
      p_language: song.language,
      p_duration: song.duration,
      p_album_name: song.albumName,
      p_album_id: song.albumId,
      p_artists: song.artists,
      p_artwork: song.artwork,
      p_force_restore: true,
    })
    if (error) throw error
    return null
  }

  if (item.entity === 'playlist') {
    if (item.action === 'delete') {
      const { error } = await supabase
        .from('user_playlists')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', item.entityId)
        .eq('user_id', userId)
      if (error) throw error
      return null
    }

    const playlist = item.payload as UserPlaylist | undefined
    if (!playlist) return null
    let expectedRevision = item.baseRevision ?? (await getPlaylistRevision(playlist.id))

    if (!expectedRevision) {
      const { data: inserted, error: insertError } = await supabase
        .from('user_playlists')
        .upsert(
          {
            id: playlist.id,
            user_id: userId,
            name: playlist.name,
            songs: mergePlaylistSongs([], playlist.songs),
            deleted_at: null,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        )
        .select()
        .maybeSingle()

      if (insertError) throw insertError
      if (inserted) {
        await setPlaylistRevision(playlist.id, (inserted as CloudPlaylistRow).revision)
        return null
      }
      expectedRevision = 1
    }

    let currentSongs = mergePlaylistSongs([], playlist.songs)
    let currentName = playlist.name
    let rev = expectedRevision

    for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt += 1) {
      const { data: updated, error } = await supabase
        .from('user_playlists')
        .update({ name: currentName, songs: currentSongs, deleted_at: null })
        .eq('id', playlist.id)
        .eq('user_id', userId)
        .eq('revision', rev)
        .select()
        .maybeSingle()

      if (error) throw error
      if (updated) {
        await setPlaylistRevision(playlist.id, (updated as CloudPlaylistRow).revision)
        return attempt > 0 ? `Merged concurrent changes to "${currentName}".` : null
      }

      const { data: latest, error: fetchError } = await supabase
        .from('user_playlists')
        .select('*')
        .eq('id', playlist.id)
        .eq('user_id', userId)
        .maybeSingle()

      if (fetchError) throw fetchError
      if (!latest) return null
      const cloudRow = latest as CloudPlaylistRow
      rev = cloudRow.revision
      currentSongs = mergePlaylistSongs(currentSongs, cloudRow.songs ?? [])
      currentName = cloudRow.name || currentName
    }
    return `Playlist "${currentName}" had a sync conflict; local changes preserved.`
  }

  return null
}

export async function flushSyncQueue(userId: string): Promise<string | null> {
  if (!supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) return null
  return withSyncLock(async () => {
    await migrateGuestQueueToUser(userId)
    const pending = await getPendingSyncOperations(userId)
    let conflictNote: string | null = null
    for (const item of pending) {
      const note = await syncSingleOperation(userId, item)
      if (note) conflictNote = note
      await removeSyncOperation(item.id)
    }
    return conflictNote
  })
}

export async function migrateAndSyncLibrary(userId: string): Promise<string | null> {
  const client = supabase
  if (!client || (typeof navigator !== 'undefined' && !navigator.onLine)) return null
  return withSyncLock(async () => {
    await migrateGuestQueueToUser(userId)
    const pending = await getPendingSyncOperations(userId)
    let conflictNote: string | null = null
    for (const item of pending) {
      const note = await syncSingleOperation(userId, item)
      if (note) conflictNote = note
      await removeSyncOperation(item.id)
    }

    const local = await loadLibrary()
    const tombstones = await getFavoriteTombstones(userId)
    const tombstoneIds = new Set(tombstones.map((t) => t.songId))

    for (const t of tombstones) {
      await client.rpc('raaga_delete_favorite', { p_song_id: t.songId })
      await clearFavoriteTombstone(t.songId)
    }

    for (const fav of local.favorites) {
      if (tombstoneIds.has(fav.id)) continue
      await client.rpc('raaga_upsert_favorite', {
        p_song_id: fav.id,
        p_name: fav.name,
        p_language: fav.language,
        p_duration: fav.duration,
        p_album_name: fav.albumName,
        p_album_id: fav.albumId,
        p_artists: fav.artists,
        p_artwork: fav.artwork,
        p_force_restore: false,
      })
    }

    const [{ data: cloudFavs, error: favErr }, { data: cloudTombstones, error: tombErr }, { data: cloudPlaylists, error: plErr }] =
      await Promise.all([
        client.from('user_favorites').select('*').eq('user_id', userId),
        client.from('user_favorite_tombstones').select('song_id').eq('user_id', userId),
        client.from('user_playlists').select('*').eq('user_id', userId).is('deleted_at', null),
      ])

    if (favErr) throw favErr
    if (tombErr) throw tombErr
    if (plErr) throw plErr

    const cloudTombstoneSet = new Set((cloudTombstones ?? []).map((t: { song_id: string }) => t.song_id))
    const mergedFavs = (cloudFavs as CloudFavoriteRow[] ?? [])
      .filter((row) => !cloudTombstoneSet.has(row.song_id))
      .map(toLibrarySongFromCloud)
    await applyLocalFavorites(mergedFavs)

    const cloudPlMap = new Map<string, CloudPlaylistRow>()
    for (const row of (cloudPlaylists as CloudPlaylistRow[] ?? [])) {
      cloudPlMap.set(row.id, row)
    }

    for (const localPl of local.playlists) {
      if (!cloudPlMap.has(localPl.id)) {
        const { data: inserted } = await client
          .from('user_playlists')
          .insert({
            id: localPl.id,
            user_id: userId,
            name: localPl.name,
            songs: mergePlaylistSongs([], localPl.songs),
          })
          .select()
          .maybeSingle()
        if (inserted) cloudPlMap.set(localPl.id, inserted as CloudPlaylistRow)
      }
    }

    const finalPlaylists: UserPlaylist[] = []
    for (const row of cloudPlMap.values()) {
      await setPlaylistRevision(row.id, row.revision, Date.parse(row.updated_at) || Date.now())
      finalPlaylists.push({
        id: row.id,
        name: row.name,
        songs: row.songs ?? [],
        createdAt: Date.parse(row.created_at) || Date.now(),
        updatedAt: Date.parse(row.updated_at) || Date.now(),
      })
    }
    await applyLocalPlaylists(finalPlaylists)

    return conflictNote
  })
}

export async function queueFavoriteUpsert(userId: string | null, song: LibrarySong): Promise<void> {
  const uid = userId ?? 'guest'
  await clearFavoriteTombstone(song.id)
  await enqueueSyncOperation({ userId: uid, entity: 'favorite', action: 'upsert', entityId: song.id, payload: song })
  if (userId) void flushSyncQueue(userId).catch(() => undefined)
}

export async function queueFavoriteDelete(userId: string | null, songId: string): Promise<void> {
  const uid = userId ?? 'guest'
  await recordFavoriteTombstone(songId, uid)
  await enqueueSyncOperation({ userId: uid, entity: 'favorite', action: 'delete', entityId: songId })
  if (userId) void flushSyncQueue(userId).catch(() => undefined)
}

export async function queuePlaylistUpsert(userId: string | null, playlist: UserPlaylist): Promise<void> {
  const uid = userId ?? 'guest'
  const baseRevision = await getPlaylistRevision(playlist.id)
  await enqueueSyncOperation({ userId: uid, entity: 'playlist', action: 'upsert', entityId: playlist.id, payload: playlist, baseRevision })
  if (userId) void flushSyncQueue(userId).catch(() => undefined)
}

export async function queuePlaylistDelete(userId: string | null, playlistId: string): Promise<void> {
  const uid = userId ?? 'guest'
  await enqueueSyncOperation({ userId: uid, entity: 'playlist', action: 'delete', entityId: playlistId })
  if (userId) void flushSyncQueue(userId).catch(() => undefined)
}
