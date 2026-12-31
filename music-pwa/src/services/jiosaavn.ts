export interface Link {
  quality: string
  url: string
}

export interface ArtistCredit {
  id?: string
  name: string
  role?: string
  image?: Link[]
  url?: string
}

export interface SaavnSong {
  id: string
  name: string
  type?: string
  language?: string
  duration?: number | null
  year?: string | null
  album?: { id?: string | null; name?: string | null; url?: string | null }
  artists?: {
    primary?: ArtistCredit[]
    featured?: ArtistCredit[]
    all?: ArtistCredit[]
  }
  image?: Link[]
  downloadUrl?: Link[]
  url?: string
}

export interface SearchPage<T> {
  total: number
  start: number
  results: T[]
}

export interface SaavnAlbum {
  id: string
  name: string
  description?: string
  year?: number | null
  type?: string
  playCount?: number | null
  language?: string
  artists?: SaavnSong['artists']
  songCount?: number | null
  url?: string
  image?: Link[]
  songs?: SaavnSong[] | null
}

export interface SaavnArtist {
  id: string
  name: string
  role?: string
  type?: string
  url?: string
  image?: Link[]
  followerCount?: number | null
  dominantLanguage?: string | null
  bio?: Array<{ text?: string | null; title?: string | null }> | null
  availableLanguages?: string[]
  topSongs?: SaavnSong[] | null
  topAlbums?: SaavnAlbum[] | null
  singles?: SaavnSong[] | null
}

export interface SaavnPlaylist {
  id: string
  name: string
  description?: string | null
  language?: string
  songCount?: number | null
  url?: string
  image?: Link[]
  songs?: SaavnSong[] | null
}

export interface SaavnLyrics {
  lyrics: string
  copyright?: string
  snippet?: string
}

export type SearchCategory = 'songs' | 'albums' | 'artists' | 'playlists'
export type Quality = '96kbps' | '160kbps' | '320kbps'

interface ApiEnvelope<T> {
  success: boolean
  data: T
  message?: string
}

export class JioSaavnError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'JioSaavnError'
    this.status = status
  }
}

const API_BASE = (import.meta.env?.VITE_JIOSAAVN_API_BASE_URL || '/api').replace(/\/+$/, '')
const REQUEST_TIMEOUT_MS = 18_000
const MAX_RETRY_WINDOW_MS = 90_000
const PREFETCH_TTL_MS = 2 * 60 * 1_000
const RETRYABLE_STATUS = new Set([429, 502, 503, 504])
const responseCache = new Map<string, unknown>()
const prefetchCache = new Map<string, { data: SaavnSong; expiresAt: number }>()
type WakingListener = (waking: boolean) => void
const wakingListeners = new Set<WakingListener>()

export function clearApiCaches() {
  responseCache.clear()
  prefetchCache.clear()
}

export function subscribeServerWaking(listener: WakingListener): () => void {
  wakingListeners.add(listener)
  return () => { wakingListeners.delete(listener) }
}

function notifyWaking(waking: boolean) {
  for (const listener of wakingListeners) listener(waking)
}

export async function pingHealth(): Promise<void> {
  try {
    await fetch(API_BASE + '/health', { method: 'GET', signal: AbortSignal.timeout(10_000) })
  } catch {
    // Best-effort wakeup ping for Render free-tier cold starts
  }
}

function waitBeforeRetry(delay: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('The request was cancelled.', 'AbortError'))
      return
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    function cancel() {
      globalThis.clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      reject(signal?.reason ?? new DOMException('The request was cancelled.', 'AbortError'))
    }
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

async function request<T>(
  path: string,
  signal?: AbortSignal,
  bypassCache = false,
  maxRetryWindowMs = MAX_RETRY_WINDOW_MS,
): Promise<T> {
  const startedAt = Date.now()
  let delayMs = 1_500
  let attempt = 0

  try {
    while (true) {
      let response: Response
      try {
        const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
        response = await fetch(API_BASE + path, {
          method: 'GET',
          signal: combined,
          headers: { Accept: 'application/json' },
        })
      } catch (error) {
        if (signal?.aborted) throw signal.reason ?? new DOMException('The request was cancelled.', 'AbortError')
        const elapsed = Date.now() - startedAt
        if (elapsed + delayMs < maxRetryWindowMs) {
          notifyWaking(true)
          await waitBeforeRetry(delayMs, signal)
          delayMs = Math.min(20_000, delayMs * 2)
          attempt += 1
          continue
        }
        if (!bypassCache && responseCache.has(path)) return responseCache.get(path) as T
        const isTimeout = error instanceof DOMException && error.name === 'TimeoutError'
        if (isTimeout) throw new JioSaavnError('The JioSaavn API timed out. Check your connection and try again.')
        throw new JioSaavnError('The JioSaavn API could not be reached after retries. Check the API server and your connection.')
      }

      if (!response.ok && RETRYABLE_STATUS.has(response.status)) {
        const elapsed = Date.now() - startedAt
        if (elapsed + delayMs < maxRetryWindowMs) {
          notifyWaking(true)
          await response.body?.cancel().catch(() => undefined)
          await waitBeforeRetry(delayMs, signal)
          delayMs = Math.min(20_000, delayMs * 2)
          attempt += 1
          continue
        }
      }

      let payload: ApiEnvelope<T> | undefined
      try {
        payload = (await response.json()) as ApiEnvelope<T>
      } catch {
        if (!response.ok) {
          if (!bypassCache && response.status >= 500 && responseCache.has(path)) {
            return responseCache.get(path) as T
          }
          const message = response.status === 429
            ? 'The JioSaavn API is rate limiting requests. Wait a moment and try again.'
            : response.status >= 500
              ? 'The JioSaavn API is temporarily unavailable (' + response.status + ').'
              : 'The JioSaavn API request failed (' + response.status + ').'
          throw new JioSaavnError(message, response.status)
        }
        throw new JioSaavnError('The JioSaavn API returned an unreadable response (' + response.status + ').', response.status)
      }

      if (!response.ok || payload?.success === false) {
        if (!bypassCache && response.status >= 500 && responseCache.has(path)) {
          return responseCache.get(path) as T
        }
        const message = response.status === 429
          ? 'The JioSaavn API is rate limiting requests. Wait a moment and try again.'
          : response.status >= 500
            ? 'The JioSaavn API is temporarily unavailable (' + response.status + ').'
            : payload?.message || 'The JioSaavn API request failed (' + response.status + ').'
        throw new JioSaavnError(message, response.status)
      }

      if (!payload || !('data' in payload)) {
        throw new JioSaavnError('The JioSaavn API response did not contain data.', response.status)
      }
      responseCache.set(path, payload.data)
      return payload.data
    }
  } finally {
    if (attempt > 0) notifyWaking(false)
  }
}

export async function searchSongs(query: string, page = 0, signal?: AbortSignal) {
  return searchCategory<SaavnSong>('songs', query, page, signal)
}

export async function searchSongsPage(query: string, page = 0, signal?: AbortSignal) {
  return searchCategoryPage<SaavnSong>('songs', query, page, signal)
}

export async function searchAlbums(query: string, page = 0, signal?: AbortSignal) {
  return searchCategory<SaavnAlbum>('albums', query, page, signal)
}

export async function searchAlbumsPage(query: string, page = 0, signal?: AbortSignal) {
  return searchCategoryPage<SaavnAlbum>('albums', query, page, signal)
}

export async function searchArtists(query: string, page = 0, signal?: AbortSignal) {
  return searchCategory<SaavnArtist>('artists', query, page, signal)
}

export async function searchArtistsPage(query: string, page = 0, signal?: AbortSignal) {
  return searchCategoryPage<SaavnArtist>('artists', query, page, signal)
}

export async function searchPlaylists(query: string, page = 0, signal?: AbortSignal) {
  return searchCategory<SaavnPlaylist>('playlists', query, page, signal)
}

export async function searchPlaylistsPage(query: string, page = 0, signal?: AbortSignal) {
  return searchCategoryPage<SaavnPlaylist>('playlists', query, page, signal)
}

async function searchCategoryPage<T>(category: SearchCategory, query: string, page: number, signal?: AbortSignal): Promise<SearchPage<T>> {
  const params = new URLSearchParams({ query, page: String(page), limit: '20' })
  const result = await request<SearchPage<T>>('/search/' + category + '?' + params, signal)
  return {
    total: result.total ?? 0,
    start: result.start ?? page * 20,
    results: result.results ?? [],
  }
}

async function searchCategory<T>(category: SearchCategory, query: string, page: number, signal?: AbortSignal) {
  const result = await searchCategoryPage<T>(category, query, page, signal)
  return result.results
}

export async function getSongDetails(
  id: string,
  signal?: AbortSignal,
  bypassCache = false,
  maxRetryWindowMs?: number,
): Promise<SaavnSong> {
  if (!bypassCache) {
    const prefetched = prefetchCache.get(id)
    if (prefetched) {
      prefetchCache.delete(id)
      if (prefetched.expiresAt > Date.now()) {
        return prefetched.data
      }
    }
  }
  const songs = await request<SaavnSong[]>(
    '/songs/' + encodeURIComponent(id),
    signal,
    bypassCache,
    maxRetryWindowMs,
  )
  if (!songs[0]) throw new JioSaavnError('Song details are unavailable for this track.')
  return songs[0]
}

export async function prefetchSongDetails(
  id: string,
  signal?: AbortSignal,
  ttlMs = PREFETCH_TTL_MS,
): Promise<void> {
  if (!id) return
  const existing = prefetchCache.get(id)
  if (existing && existing.expiresAt > Date.now()) return
  const songs = await request<SaavnSong[]>('/songs/' + encodeURIComponent(id), signal, true, 10_000)
  if (songs[0]) {
    prefetchCache.set(id, { data: songs[0], expiresAt: Date.now() + ttlMs })
  }
}

export async function getSongSuggestions(id: string, limit = 10, signal?: AbortSignal): Promise<SaavnSong[]> {
  const params = new URLSearchParams({ limit: String(limit) })
  return request<SaavnSong[]>('/songs/' + encodeURIComponent(id) + '/suggestions?' + params, signal)
}

export async function getSongLyrics(id: string, signal?: AbortSignal): Promise<SaavnLyrics | null> {
  try {
    return await request<SaavnLyrics>('/songs/' + encodeURIComponent(id) + '/lyrics', signal)
  } catch (error) {
    if (error instanceof JioSaavnError && error.status === 404) return null
    throw error
  }
}

export async function getAlbumDetails(id: string, signal?: AbortSignal): Promise<SaavnAlbum> {
  const params = new URLSearchParams({ id })
  return request<SaavnAlbum>('/albums?' + params, signal)
}

export async function getArtistDetails(id: string, signal?: AbortSignal): Promise<SaavnArtist> {
  const params = new URLSearchParams({ songCount: '30', albumCount: '20' })
  return request<SaavnArtist>('/artists/' + encodeURIComponent(id) + '?' + params, signal)
}

export async function getPlaylistDetails(id: string, signal?: AbortSignal): Promise<SaavnPlaylist> {
  const params = new URLSearchParams({ id, page: '0', limit: '50' })
  return request<SaavnPlaylist>('/playlists?' + params, signal)
}

export function isSafeMediaUrl(url: string | undefined): url is string {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function getPlaybackUrl(song: SaavnSong, preferred: Quality = '160kbps'): Link | undefined {
  const links = (song.downloadUrl ?? []).filter((link) => isSafeMediaUrl(link.url))
  const order: Quality[] = preferred === '320kbps'
    ? ['320kbps', '160kbps', '96kbps']
    : preferred === '96kbps'
      ? ['96kbps', '160kbps', '320kbps']
      : ['160kbps', '96kbps', '320kbps']
  return order.map((quality) => links.find((link) => link.quality === quality)).find(Boolean) ?? links[0]
}

export function getArtistNames(song: SaavnSong): string {
  const credits = song.artists?.primary?.length ? song.artists.primary : song.artists?.all ?? []
  const names = [...new Set(credits.map((artist) => artist.name).filter(Boolean))]
  return names.length ? names.join(', ') : 'Unknown artist'
}

export function getArtwork(item: { image?: Link[] }, quality = '500x500'): string | undefined {
  const images = (item.image ?? []).filter((image) => isSafeMediaUrl(image.url))
  return images.find((image) => image.quality === quality)?.url
    ?? images.find((image) => image.quality === '150x150')?.url
    ?? images.at(-1)?.url
}


