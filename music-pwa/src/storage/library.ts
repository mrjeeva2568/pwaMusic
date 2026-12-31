import { openDB, type DBSchema } from 'idb'
import type { SaavnSong } from '../services/jiosaavn'

export interface LibrarySong {
  id: string
  name: string
  language: string
  duration: number | null
  albumName: string
  albumId: string | null
  artists: string
  artwork: string
}

export interface UserPlaylist {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  songs: LibrarySong[]
}

export interface RecentSong extends LibrarySong {
  playedAt: number
}

export type QualitySetting = '96kbps' | '160kbps' | '320kbps'

export interface AppSettings {
  language: string
  preferredQuality: QualitySetting
  volume: number
  autoplay: boolean
}

interface SettingRecord<T = unknown> {
  key: string
  value: T
}

interface RaagaDatabase extends DBSchema {
  favorites: { key: string; value: LibrarySong }
  playlists: { key: string; value: UserPlaylist }
  recent: { key: string; value: RecentSong }
  settings: { key: string; value: SettingRecord }
}

const dbPromise = openDB<RaagaDatabase>('raaga-app-data', 1, {
  upgrade(db) {
    db.createObjectStore('favorites', { keyPath: 'id' })
    db.createObjectStore('playlists', { keyPath: 'id' })
    db.createObjectStore('recent', { keyPath: 'id' })
    db.createObjectStore('settings', { keyPath: 'key' })
  },
})

export function getDb() {
  return dbPromise
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'All languages',
  preferredQuality: '160kbps',
  volume: 0.8,
  autoplay: false,
}

export function toLibrarySong(song: SaavnSong): LibrarySong {
  const credits = song.artists?.primary?.length ? song.artists.primary : song.artists?.all ?? []
  const artists = [...new Set(credits.map((artist) => artist.name).filter(Boolean))].join(', ')
  const artwork = song.image?.find((image) => image.quality === '500x500')?.url
    ?? song.image?.find((image) => image.quality === '150x150')?.url
    ?? song.image?.at(-1)?.url
    ?? ''
  return {
    id: song.id,
    name: song.name,
    language: song.language || 'Unknown',
    duration: song.duration ?? null,
    albumName: song.album?.name || 'Single',
    albumId: song.album?.id ?? null,
    artists: artists || 'Unknown artist',
    artwork,
  }
}

export async function loadLibrary() {
  const db = await dbPromise
  const [favorites, playlists, recent] = await Promise.all([
    db.getAll('favorites'),
    db.getAll('playlists'),
    db.getAll('recent'),
  ])
  return {
    favorites,
    playlists: playlists.sort((a, b) => b.updatedAt - a.updatedAt),
    recent: recent.sort((a, b) => b.playedAt - a.playedAt),
  }
}

export async function saveFavorite(song: SaavnSong) {
  const db = await dbPromise
  await db.put('favorites', toLibrarySong(song))
}

export async function deleteFavorite(id: string) {
  const db = await dbPromise
  await db.delete('favorites', id)
}

export async function rememberSong(song: SaavnSong) {
  const db = await dbPromise
  const saved = { ...toLibrarySong(song), playedAt: Date.now() }
  const tx = db.transaction('recent', 'readwrite')
  await tx.store.put(saved)
  const all = await tx.store.getAll()
  all.sort((a, b) => b.playedAt - a.playedAt)
  await Promise.all(all.slice(50).map((entry) => tx.store.delete(entry.id)))
  await tx.done
}

export async function createPlaylist(name: string): Promise<UserPlaylist> {
  const db = await dbPromise
  const now = Date.now()
  const playlist: UserPlaylist = {
    id: crypto.randomUUID(),
    name: name.trim(),
    createdAt: now,
    updatedAt: now,
    songs: [],
  }
  await db.put('playlists', playlist)
  return playlist
}

export async function appendToPlaylist(playlistId: string, song: SaavnSong) {
  const db = await dbPromise
  const playlist = await db.get('playlists', playlistId)
  if (!playlist) throw new Error('Playlist not found.')
  const savedSong = toLibrarySong(song)
  if (!playlist.songs.some((entry) => entry.id === savedSong.id)) playlist.songs.push(savedSong)
  playlist.updatedAt = Date.now()
  await db.put('playlists', playlist)
}

export async function deletePlaylist(id: string) {
  const db = await dbPromise
  await db.delete('playlists', id)
}

export async function renamePlaylist(id: string, name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Playlist name cannot be empty.')
  const db = await dbPromise
  const playlist = await db.get('playlists', id)
  if (!playlist) throw new Error('Playlist not found.')
  playlist.name = trimmed
  playlist.updatedAt = Date.now()
  await db.put('playlists', playlist)
}

export async function removeFromPlaylist(playlistId: string, songId: string) {
  const db = await dbPromise
  const playlist = await db.get('playlists', playlistId)
  if (!playlist) throw new Error('Playlist not found.')
  playlist.songs = playlist.songs.filter((entry) => entry.id !== songId)
  playlist.updatedAt = Date.now()
  await db.put('playlists', playlist)
}

export async function reorderPlaylistSongs(playlistId: string, fromIndex: number, toIndex: number) {
  const db = await dbPromise
  const playlist = await db.get('playlists', playlistId)
  if (!playlist) throw new Error('Playlist not found.')
  if (
    fromIndex < 0 || fromIndex >= playlist.songs.length
    || toIndex < 0 || toIndex >= playlist.songs.length
    || fromIndex === toIndex
  ) return
  const [moved] = playlist.songs.splice(fromIndex, 1)
  if (!moved) return
  playlist.songs.splice(toIndex, 0, moved)
  playlist.updatedAt = Date.now()
  await db.put('playlists', playlist)
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await dbPromise
  const [language, preferredQuality, volume, autoplay] = await Promise.all([
    db.get('settings', 'language'),
    db.get('settings', 'preferredQuality'),
    db.get('settings', 'volume'),
    db.get('settings', 'autoplay'),
  ])
  return {
    language: typeof language?.value === 'string' ? language.value : DEFAULT_SETTINGS.language,
    preferredQuality: isQuality(preferredQuality?.value) ? preferredQuality.value : DEFAULT_SETTINGS.preferredQuality,
    volume: typeof volume?.value === 'number' ? Math.max(0, Math.min(1, volume.value)) : DEFAULT_SETTINGS.volume,
    autoplay: typeof autoplay?.value === 'boolean' ? autoplay.value : DEFAULT_SETTINGS.autoplay,
  }
}

export async function saveSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  const db = await dbPromise
  await db.put('settings', { key, value })
}

function isQuality(value: unknown): value is QualitySetting {
  return value === '96kbps' || value === '160kbps' || value === '320kbps'
}

