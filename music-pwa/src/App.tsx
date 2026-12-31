import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  AlertCircle, AudioLines, Clock3, Download, Heart, House, Library, ListMusic, LogOut, Radio, RefreshCw, Search, Settings2, UserRound, WifiOff,
  type LucideIcon,
} from 'lucide-react'
import { startBackgroundRefreshListeners } from './services/backgroundRefresh'
import { AuthPage } from './components/AuthPage'
import { isSupabaseConfigured, signOutUser, supabase } from './services/supabase'
import {
  flushSyncQueue,
  migrateAndSyncLibrary,
  queueFavoriteDelete,
  queueFavoriteUpsert,
  queuePlaylistDelete,
  queuePlaylistUpsert,
} from './services/cloudSync'
import { registerSW } from 'virtual:pwa-register'
import { DiscoverPage } from './components/DiscoverPage'
import { LibraryPage, type LibrarySection } from './components/LibraryPage'
import { PlayerBar, type RepeatMode } from './components/PlayerBar'
import type { InitialSeekTarget } from './player/streamRecovery'
import {
  appendQueueItem, canAdvance, canRetreat, planNext, planPrevious, remapIndexes, type TransportSnapshot, type TransportStep,
} from './player/transport'
import { getPlaybackUrl, getSongDetails, getSongSuggestions, prefetchSongDetails, type Quality, type SaavnSong } from './services/jiosaavn'
import {
  appendToPlaylist, createPlaylist as createLocalPlaylist, DEFAULT_SETTINGS, deleteFavorite, deletePlaylist,
  loadLibrary, loadSettings, rememberSong, removeFromPlaylist as removeSongFromLocalPlaylist,
  renamePlaylist as renameLocalPlaylist, reorderPlaylistSongs as reorderLocalPlaylistSongs,
  saveFavorite, saveSetting, toLibrarySong,
  type AppSettings, type LibrarySong, type RecentSong, type UserPlaylist,
} from './storage/library'
import {
  clearPlaybackSession, loadPlaybackSession, savePlaybackSession, saveQuickPosition,
} from './storage/sessionStore'

type Section = 'home' | 'search' | LibrarySection | 'settings'

const primaryNav: Array<{ id: Section; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Your Library', icon: Library },
  { id: 'favorites', label: 'Favorites', icon: Heart },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
]

function App() {
  const [section, setSection] = useState<Section>('home')
  const [language, setLanguage] = useState(DEFAULT_SETTINGS.language)
  const [quality, setQuality] = useState<Quality>(DEFAULT_SETTINGS.preferredQuality)
  const [volume, setVolume] = useState(DEFAULT_SETTINGS.volume)
  const [autoplay, setAutoplay] = useState(DEFAULT_SETTINGS.autoplay)
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null)
  const isStandalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as { standalone?: boolean }).standalone))

  useEffect(() => {
    return startBackgroundRefreshListeners()
  }, [])

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as unknown as { prompt: () => Promise<void> })
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])
  const [favorites, setFavorites] = useState<LibrarySong[]>([])
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([])
  const [recent, setRecent] = useState<RecentSong[]>([])
  const [libraryError, setLibraryError] = useState('')
  const [libraryReady, setLibraryReady] = useState(false)
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [queue, setQueue] = useState<SaavnSong[]>([])
  const [currentIndex, setCurrentIndex] = useState<number | null>(null)
  const [currentSong, setCurrentSong] = useState<SaavnSong | null>(null)
  const [streamUrl, setStreamUrl] = useState('')
  const [streamLoading, setStreamLoading] = useState(false)
  const [streamError, setStreamError] = useState('')
  const [playToken, setPlayToken] = useState(0)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<RepeatMode>('off')
  const [history, setHistory] = useState<number[]>([])
  const [shufflePlayed, setShufflePlayed] = useState<number[]>([])
  const [replayToken, setReplayToken] = useState(0)
  const [initialSeek, setInitialSeek] = useState<InitialSeekTarget | null>(null)
  const [statusNote, setStatusNote] = useState('')
  const [notice, setNotice] = useState('')
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false))
  const [updateReady, setUpdateReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null)
  const resolutionSequence = useRef(0)
  const queueRef = useRef<SaavnSong[]>([])
  const indexRef = useRef<number | null>(null)
  const shuffleRef = useRef(false)
  const repeatRef = useRef<RepeatMode>('off')
  const historyRef = useRef<number[]>([])
  const shufflePlayedRef = useRef<number[]>([])
  const streamUrlRef = useRef('')
  const currentSongRef = useRef<SaavnSong | null>(null)
  const playbackPositionRef = useRef(0)
  const sessionRestoredRef = useRef(false)
  const lastSessionSaveRef = useRef(0)
  const userIdRef = useRef<string | undefined>(undefined)
  const prevSessionUserIdRef = useRef<string | null | undefined>(undefined)
  const activeResolution = useRef<{
    key: string
    id: number
    controller: AbortController
    promise: Promise<void>
  } | null>(null)

  async function refreshLibrary() {
    try {
      const data = await loadLibrary()
      setFavorites(data.favorites)
      setPlaylists(data.playlists)
      setRecent(data.recent)
      setLibraryError('')
    } catch {
      setLibraryError('Your browser could not open the local library. Check that site storage is available.')
    }
  }

  useEffect(() => {
    void loadSettings().then((settings: AppSettings) => {
      setLanguage(settings.language)
      setQuality(settings.preferredQuality)
      setVolume(settings.volume)
      setAutoplay(settings.autoplay)
    }).catch(() => setLibraryError('Preferences could not be loaded from browser storage.'))
    void refreshLibrary().finally(() => setLibraryReady(true))
  }, [])

  useEffect(() => {
    const updateSW = registerSW({
      onNeedRefresh() {
        setUpdateReady(true)
      },
    })
    updateSwRef.current = updateSW
  }, [])

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false)
      if (user?.id) {
        void flushSyncQueue(user.id).then((note) => {
          if (note) setNotice(note)
          return refreshLibrary()
        }).catch(() => undefined)
      }
    }
    function handleOffline() { setIsOffline(true) }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    void migrateAndSyncLibrary(user.id)
      .then((note) => {
        if (note) setNotice(note)
        return refreshLibrary()
      })
      .catch(() => undefined)
  }, [user?.id])

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      return
    }
    let mounted = true
    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!mounted) return
        if (error) setAuthError(error.message)
        setUser(data.session?.user ?? null)
      })
      .finally(() => {
        if (mounted) setAuthLoading(false)
      })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true)
      }
      setUser(session?.user ?? null)
      setAuthLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  async function handleSignOut() {
    if (authBusy) return
    setAuthBusy(true)
    setAuthError('')
    try {
      await clearPlaybackSession(user?.id)
      resetPlayerState()
      await signOutUser()
      setPasswordRecovery(false)
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Could not sign out right now.')
    } finally {
      setAuthBusy(false)
    }
  }

  useEffect(() => () => {
    resolutionSequence.current += 1
    activeResolution.current?.controller.abort()
    activeResolution.current = null
  }, [])

  queueRef.current = queue
  indexRef.current = currentIndex
  shuffleRef.current = shuffle
  repeatRef.current = repeat
  historyRef.current = history
  shufflePlayedRef.current = shufflePlayed
  streamUrlRef.current = streamUrl
  currentSongRef.current = currentSong
  userIdRef.current = user?.id

  async function persistSessionNow() {
    if (!sessionRestoredRef.current || queueRef.current.length === 0) return
    lastSessionSaveRef.current = Date.now()
    await savePlaybackSession(userIdRef.current, {
      queue: queueRef.current,
      currentIndex: indexRef.current,
      position: playbackPositionRef.current,
      shuffle: shuffleRef.current,
      repeat: repeatRef.current,
      history: historyRef.current,
      shufflePlayed: shufflePlayedRef.current,
    }).catch(() => undefined)
  }

  useEffect(() => {
    if (authLoading) return
    let active = true
    const nextUserId = user?.id ?? null
    const userChanged = prevSessionUserIdRef.current !== undefined && prevSessionUserIdRef.current !== nextUserId
    prevSessionUserIdRef.current = nextUserId
    sessionRestoredRef.current = false
    if (userChanged) {
      resetPlayerState()
    }
    void loadPlaybackSession(user?.id)
      .then((saved) => {
        if (!active) return
        if (saved && saved.queue.length > 0) {
          const idx = saved.currentIndex !== null && saved.currentIndex >= 0 && saved.currentIndex < saved.queue.length
            ? saved.currentIndex
            : 0
          const restoredSong = saved.queue[idx]
          queueRef.current = saved.queue
          indexRef.current = idx
          shuffleRef.current = saved.shuffle
          repeatRef.current = saved.repeat
          historyRef.current = saved.history
          shufflePlayedRef.current = saved.shufflePlayed
          playbackPositionRef.current = saved.position
          setQueue(saved.queue)
          setCurrentIndex(idx)
          setShuffle(saved.shuffle)
          setRepeat(saved.repeat)
          setHistory(saved.history)
          setShufflePlayed(saved.shufflePlayed)
          setInitialSeek(saved.position > 0 && restoredSong?.id ? { songId: restoredSong.id, position: saved.position } : null)
          void resolveTrack(saved.queue, idx, quality, false, false, false)
        }
      })
      .finally(() => {
        if (active) sessionRestoredRef.current = true
      })
    return () => { active = false }
    // Restore only when auth state settles or user switches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id])

  useEffect(() => {
    if (!sessionRestoredRef.current || queue.length === 0) return
    void persistSessionNow()
  }, [queue, currentIndex, shuffle, repeat, history, shufflePlayed])

  useEffect(() => {
    const saveOnHide = () => {
      if (document.visibilityState === 'hidden') void persistSessionNow()
    }
    const saveOnPageHide = () => { void persistSessionNow() }
    document.addEventListener('visibilitychange', saveOnHide)
    window.addEventListener('pagehide', saveOnPageHide)
    return () => {
      document.removeEventListener('visibilitychange', saveOnHide)
      window.removeEventListener('pagehide', saveOnPageHide)
    }
  }, [])

  function cleanQueue(songs: SaavnSong[]) {
    return songs.flatMap((song) => {
      if (!song.id) return []
      const { downloadUrl: _streamLinks, ...metadata } = song
      return [metadata]
    })
  }

  function readTransport(): TransportSnapshot {
    return {
      queueLength: queueRef.current.length,
      currentIndex: indexRef.current,
      shuffle: shuffleRef.current,
      repeat: repeatRef.current,
      shufflePlayed: shufflePlayedRef.current,
      history: historyRef.current,
    }
  }

  function rememberTransport(step: Extract<TransportStep, { type: 'goto' }>) {
    historyRef.current = step.history
    shufflePlayedRef.current = step.shufflePlayed
    setHistory(step.history)
    setShufflePlayed(step.shufflePlayed)
  }

  function restartCurrent() {
    setReplayToken((value) => value + 1)
  }

  function applyStep(step: TransportStep) {
    if (step.type === 'restart') {
      restartCurrent()
      return
    }
    if (step.type === 'goto') {
      rememberTransport(step)
      void resolveTrack(queueRef.current, step.index)
    }
  }

  function resolveTrack(
    songs: SaavnSong[],
    index: number,
    preferredQuality: Quality = quality,
    preserveStream = false,
    bypassCache = false,
    autoPlay = true,
  ): Promise<void> {
    const song = songs[index]
    if (!song?.id || !Number.isInteger(index) || index < 0 || index >= songs.length) return Promise.resolve()
    const requestKey = song.id + ':' + preferredQuality + ':' + (bypassCache ? 'fresh' : 'cached')
    if (activeResolution.current?.key === requestKey) return activeResolution.current.promise

    activeResolution.current?.controller.abort()
    const controller = new AbortController()
    const requestId = ++resolutionSequence.current
    const keepCurrentStream = preserveStream && currentSongRef.current?.id === song.id && streamUrlRef.current
    setCurrentIndex(index)
    setCurrentSong(song)
    if (!keepCurrentStream) {
      setStreamUrl('')
      setStatusNote('')
    }
    setStreamError('')
    setStreamLoading(true)
    const promise = (async () => {
      try {
        const details = await getSongDetails(song.id, controller.signal, bypassCache)
        if (requestId !== resolutionSequence.current) return
        const stream = getPlaybackUrl(details, preferredQuality)
        if (!stream?.url) throw new Error('JioSaavn did not provide a playable stream for this track.')
        const fallback = stream.quality !== preferredQuality
        setStatusNote(fallback ? 'Playing at ' + stream.quality.replace('kbps', ' kbps') + ' because ' + preferredQuality.replace('kbps', ' kbps') + ' is unavailable.' : '')
        setCurrentSong(details)
        if (keepCurrentStream && stream.url === streamUrlRef.current) return
        setStreamUrl(stream.url)
        if (autoPlay) setPlayToken((value) => value + 1)
      } catch (error) {
        if (controller.signal.aborted || requestId !== resolutionSequence.current) return
        setStreamError(error instanceof Error ? error.message : 'This track is unavailable to play right now.')
      } finally {
        if (requestId === resolutionSequence.current) {
          activeResolution.current = null
          setStreamLoading(false)
        }
      }
    })()
    activeResolution.current = { key: requestKey, id: requestId, controller, promise }
    return promise
  }

  function resetTransport(playedIndex: number | null) {
    historyRef.current = []
    const played = shuffleRef.current && playedIndex !== null ? [playedIndex] : []
    shufflePlayedRef.current = played
    setHistory([])
    setShufflePlayed(played)
  }

  function playList(songs: SaavnSong[], index: number) {
    const items = cleanQueue(songs)
    if (!Number.isInteger(index) || index < 0 || index >= items.length) return
    setQueue(items)
    queueRef.current = items
    resetTransport(shuffleRef.current ? index : null)
    void resolveTrack(items, index)
  }

  const transport = readTransport()
  const canNext = canAdvance(transport)
  const canPrevious = canRetreat(transport)

  function nextTrack() {
    applyStep(planNext(readTransport()))
  }

  async function handleEnded() {
    const snap = readTransport()
    const atLinearEnd =
      snap.repeat === 'off' &&
      !snap.shuffle &&
      snap.currentIndex !== null &&
      snap.currentIndex === snap.queueLength - 1

    if (atLinearEnd && autoplay && currentSongRef.current?.id) {
      try {
        const suggestions = await getSongSuggestions(currentSongRef.current.id, 10)
        const items = cleanQueue(suggestions)
        if (items.length > 0) {
          const nextQueue = [...queueRef.current, ...items]
          const nextIndex = queueRef.current.length
          queueRef.current = nextQueue
          setQueue(nextQueue)
          void resolveTrack(nextQueue, nextIndex)
          return
        }
      } catch {
        // Autoplay is best-effort; fall back to wrap-around if suggestions fail.
      }
    }

    const step = planNext(snap)
    if (step.type !== 'none') {
      applyStep(step)
    }
  }

  async function playSimilar(song: SaavnSong) {
    try {
      const suggestions = await getSongSuggestions(song.id, 10)
      const items = cleanQueue(suggestions)
      if (items.length === 0) {
        setNotice('No similar tracks were found for this song.')
        return
      }
      playList(items, 0)
      setNotice('Playing similar tracks.')
    } catch {
      setNotice('Could not load similar tracks right now.')
    }
  }

  function previousTrack() {
    applyStep(planPrevious(readTransport()))
  }

  function jumpTo(index: number) {
    const current = readTransport()
    if (!Number.isInteger(index) || index < 0 || index >= current.queueLength || index === current.currentIndex) return
    applyStep({
      type: 'goto',
      index,
      history: current.shuffle && current.currentIndex !== null ? [...current.history, current.currentIndex] : current.history,
      shufflePlayed: current.shuffle ? [...new Set([...current.shufflePlayed, index])] : current.shufflePlayed,
    })
  }

  function removeQueueItem(index: number) {
    const current = indexRef.current
    const items = queueRef.current
    if ((current !== null && index === current) || !Number.isInteger(index) || index < 0 || index >= items.length) return
    const nextItems = items.filter((_, itemIndex) => itemIndex !== index)
    const nextIndex = current === null ? null : index < current ? current - 1 : current
    queueRef.current = nextItems
    indexRef.current = nextIndex
    const nextHistory = remapIndexes(historyRef.current, index)
    const nextPlayed = remapIndexes(shufflePlayedRef.current, index)
    historyRef.current = nextHistory
    shufflePlayedRef.current = nextPlayed
    setQueue(nextItems)
    setCurrentIndex(nextIndex)
    setHistory(nextHistory)
    setShufflePlayed(nextPlayed)
  }

  function resetPlayerState() {
    resolutionSequence.current += 1
    activeResolution.current?.controller.abort()
    activeResolution.current = null
    queueRef.current = []
    indexRef.current = null
    currentSongRef.current = null
    streamUrlRef.current = ''
    shuffleRef.current = false
    repeatRef.current = 'off'
    historyRef.current = []
    shufflePlayedRef.current = []
    playbackPositionRef.current = 0
    setQueue([])
    setCurrentIndex(null)
    setCurrentSong(null)
    setStreamUrl('')
    setStreamError('')
    setPlayToken(0)
    setInitialSeek(null)
    setStreamLoading(false)
    setStatusNote('')
    setShuffle(false)
    setRepeat('off')
    setHistory([])
    setShufflePlayed([])
  }

  function stopPlayback() {
    resetPlayerState()
    void clearPlaybackSession(user?.id)
  }

  function clearQueue() {
    stopPlayback()
  }

  async function onStarted() {
    const song = currentSongRef.current
    if (!song) return
    try {
      await rememberSong(song)
      const entry = { ...toLibrarySong(song), playedAt: Date.now() }
      setRecent((items) => [entry, ...items.filter((item) => item.id !== entry.id)].slice(0, 50))
    } catch {
      setLibraryError('Playback works, but this track could not be added to browser history.')
    }
  }

  async function toggleFavorite(song: SaavnSong) {
    const saved = favorites.some((entry) => entry.id === song.id)
    try {
      if (saved) {
        await deleteFavorite(song.id)
        void queueFavoriteDelete(user?.id ?? null, song.id)
      } else {
        await saveFavorite(song)
        void queueFavoriteUpsert(user?.id ?? null, toLibrarySong(song))
      }
      await refreshLibrary()
      setNotice(saved ? 'Removed from favorites.' : 'Saved to favorites.')
    } catch {
      setLibraryError('The favorites list could not be updated.')
    }
  }

  function isFavorite(song: SaavnSong) {
    return favorites.some((entry) => entry.id === song.id)
  }

  function addQueue(song: SaavnSong) {
    const cleaned = cleanQueue([song])
    if (cleaned.length === 0) return
    const next = appendQueueItem(queueRef.current, cleaned[0])
    if (next === queueRef.current) {
      setNotice('This track is already at the end of the queue.')
      return
    }
    queueRef.current = next
    setQueue(next)
    setNotice('Added to the end of the queue.')
  }

  async function addToPlaylist(song: SaavnSong) {
    try {
      let target = playlists.find((item) => item.id === selectedPlaylistId) ?? playlists[0]
      if (!target) target = await createLocalPlaylist('My playlist')
      await appendToPlaylist(target.id, song)
      setSelectedPlaylistId(target.id)
      await refreshLibrary()
      const updated = (await loadLibrary()).playlists.find((p) => p.id === target.id)
      if (updated) void queuePlaylistUpsert(user?.id ?? null, updated)
      setNotice('Added to ' + target.name + '.')
    } catch {
      setLibraryError('This song could not be added to a playlist.')
    }
  }

  async function createPlaylist(name: string) {
    try {
      const playlist = await createLocalPlaylist(name)
      setSelectedPlaylistId(playlist.id)
      await refreshLibrary()
      void queuePlaylistUpsert(user?.id ?? null, playlist)
      setNotice('Playlist created.')
      return playlist
    } catch {
      setLibraryError('The playlist could not be created in browser storage.')
      throw new Error('Playlist could not be created.')
    }
  }

  async function removePlaylist(id: string) {
    try {
      await deletePlaylist(id)
      if (selectedPlaylistId === id) setSelectedPlaylistId(null)
      await refreshLibrary()
      void queuePlaylistDelete(user?.id ?? null, id)
      setNotice('Playlist deleted.')
    } catch {
      setLibraryError('The playlist could not be deleted.')
    }
  }

  async function renamePlaylist(id: string, name: string) {
    try {
      await renameLocalPlaylist(id, name)
      await refreshLibrary()
      const updated = (await loadLibrary()).playlists.find((p) => p.id === id)
      if (updated) void queuePlaylistUpsert(user?.id ?? null, updated)
      setNotice('Playlist renamed.')
    } catch {
      setLibraryError('The playlist could not be renamed.')
    }
  }

  async function removeFromPlaylist(playlistId: string, songId: string) {
    try {
      await removeSongFromLocalPlaylist(playlistId, songId)
      await refreshLibrary()
      const updated = (await loadLibrary()).playlists.find((p) => p.id === playlistId)
      if (updated) void queuePlaylistUpsert(user?.id ?? null, updated)
      setNotice('Removed song from playlist.')
    } catch {
      setLibraryError('The song could not be removed from the playlist.')
    }
  }

  async function reorderPlaylist(playlistId: string, fromIndex: number, toIndex: number) {
    try {
      await reorderLocalPlaylistSongs(playlistId, fromIndex, toIndex)
      await refreshLibrary()
      const updated = (await loadLibrary()).playlists.find((p) => p.id === playlistId)
      if (updated) void queuePlaylistUpsert(user?.id ?? null, updated)
    } catch {
      setLibraryError('The playlist order could not be updated.')
    }
  }

  function changeLanguage(nextLanguage: string) {
    setLanguage(nextLanguage)
    void saveSetting('language', nextLanguage).catch(() => setLibraryError('The language preference could not be saved.'))
  }

  function changeQuality(nextQuality: Quality) {
    setQuality(nextQuality)
    void saveSetting('preferredQuality', nextQuality)
    if (currentIndex !== null) void resolveTrack(queue, currentIndex, nextQuality, true)
  }

  function selectSection(nextSection: Section) {
    setSection(nextSection)
    setNotice('')
  }

  const auxiliaryNav = [
    { id: 'recent' as const, label: 'Recently played', icon: Clock3 },
    { id: 'queue' as const, label: 'Play queue', icon: AudioLines },
    { id: 'settings' as const, label: 'Settings', icon: Settings2 },
  ]

  const librarySection = section === 'favorites' || section === 'playlists' || section === 'recent' || section === 'queue' || section === 'library'
    ? section
    : null

  if (isSupabaseConfigured) {
    if (authLoading) {
      return (
        <main className="grid min-h-dvh place-items-center bg-[#090b0d] text-xs text-[#8d9692]">
          Checking session...
        </main>
      )
    }
    if (passwordRecovery) {
      return <AuthPage initialView="reset" onResetComplete={() => setPasswordRecovery(false)} />
    }
    if (!user) {
      return <AuthPage initialView="login" />
    }
  }

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[#090b0d] text-[#f3f4ef] selection:bg-[#b5ef68] selection:text-[#13200a]">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[252px] flex-col border-r border-white/[0.07] bg-[#0b0e10] px-5 pb-6 pt-7 lg:flex">
        <Brand onHome={() => selectSection('home')} />
        <p className="mt-10 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#727a78]">Listen</p>
        <nav aria-label="Main navigation" className="mt-3 space-y-1">
          {primaryNav.map(({ id, label, icon: Icon }) => <NavButton key={id} active={section === id} label={label} icon={Icon} onClick={() => selectSection(id)} />)}
        </nav>
        <p className="mb-2 mt-9 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#727a78]">Your space</p>
        <nav aria-label="Library navigation" className="space-y-1">
          {auxiliaryNav.map(({ id, label, icon: Icon }) => <NavButton key={id} active={section === id} label={label} icon={Icon} onClick={() => selectSection(id)} count={id === 'queue' ? queue.length : undefined} />)}
        </nav>
        <div className="mt-auto space-y-3">
          {isSupabaseConfigured && user && (
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="grid size-8 shrink-0 place-items-center rounded-full bg-[#b5ef68]/15 text-[#b5ef68]"><UserRound size={15} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[#f3f4ef]">{user.email || 'Signed in'}</p>
                  </div>
                </div>
                <button type="button" disabled={authBusy} onClick={() => void handleSignOut()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-2 text-xs font-medium text-[#d7dcd8] transition hover:bg-white/[0.08] disabled:opacity-50"><LogOut size={13} /> {authBusy ? 'Signing out...' : 'Sign out'}</button>
              </div>
            </div>
          )}
          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
            <div className="flex items-center gap-2 text-[#b5ef68]"><Radio size={14} /><span className="text-[10px] font-semibold uppercase tracking-[0.16em]">JioSaavn source</span></div>
            <p className="mt-2 text-xs leading-5 text-[#8d9692]">Fresh stream links are requested for playback. Some tracks may be unavailable.</p>
          </div>
        </div>
      </aside>

      <div className="min-h-dvh lg:pl-[252px]">
        <header className="sticky top-0 z-10 border-b border-white/[0.06] bg-[#090b0d]/90 px-4 py-4 backdrop-blur-xl sm:px-7 lg:px-10">
          <div className="mx-auto flex max-w-[1500px] items-center justify-between">
            <div className="lg:hidden"><Brand onHome={() => selectSection('home')} compact /></div>
            <div className="hidden items-center gap-2 text-sm text-[#8d9692] lg:flex"><span>VYBEON</span><span className="text-[#4c5350]">/</span><span className="text-[#f3f4ef]">{primaryNav.find((item) => item.id === section)?.label ?? auxiliaryNav.find((item) => item.id === section)?.label ?? 'Your Library'}</span></div>
            <div className="flex items-center gap-2">
              {!isStandalone && installPrompt && (
                <button
                  type="button"
                  onClick={() => {
                    void installPrompt.prompt()
                    setInstallPrompt(null)
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#b5ef68]/30 bg-[#b5ef68]/10 px-3.5 text-xs font-semibold text-[#d9f6b5] transition hover:bg-[#b5ef68]/20"
                >
                  <Download size={14} />
                  <span>Install App</span>
                </button>
              )}
              <button type="button" onClick={() => selectSection('settings')} aria-label="Open settings" className="grid size-10 place-items-center rounded-full border border-white/[0.08] bg-white/[0.035] text-[#aab2ae] transition hover:border-[#b5ef68]/30 hover:text-[#d9f6b5]"><Settings2 size={17} /></button>
            </div>
          </div>
        </header>

        <div className="mx-auto min-h-[calc(100dvh-72px)] max-w-[1500px] px-4 pb-[220px] pt-6 sm:px-7 sm:pt-9 lg:px-10 lg:pb-[170px]">
          {isOffline && (
            <div role="status" className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] px-4 py-3 text-xs text-amber-100">
              <WifiOff size={15} className="shrink-0" />
              <span className="flex-1">You are offline. Your saved library is available, but streaming requires an internet connection.</span>
            </div>
          )}
          {updateReady && (
            <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-[#b5ef68]/25 bg-[#b5ef68]/[0.08] px-4 py-3 text-xs text-[#d9f6b5]">
              <RefreshCw size={15} className="shrink-0" />
              <span className="flex-1">A new version of Raaga is available.</span>
              <button type="button" onClick={() => { void persistSessionNow().finally(() => void updateSwRef.current?.(true)) }} className="rounded-lg bg-[#b5ef68] px-3 py-1.5 font-semibold text-[#17220e] hover:bg-[#caf58f]">Reload</button>
            </div>
          )}
          {(section === 'home' || section === 'search') && (
            <DiscoverPage
              mode={section}
              language={language}
              recent={recent}
              favorites={favorites}
              onLanguageChange={changeLanguage}
              isFavorite={isFavorite}
              onPlay={playList}
              onFavorite={(song) => void toggleFavorite(song)}
              onQueue={addQueue}
              onPlaylist={(song) => void addToPlaylist(song)}
            />
          )}

          {librarySection && <LibraryPage
            section={librarySection}
            favorites={favorites}
            playlists={playlists}
            recent={recent}
            queue={queue}
            currentIndex={currentIndex}
            selectedPlaylistId={selectedPlaylistId}
            onSelectPlaylist={setSelectedPlaylistId}
            isFavorite={isFavorite}
            onPlay={playList}
            onFavorite={(song) => void toggleFavorite(song)}
            onQueue={addQueue}
            onAdd={(song) => void addToPlaylist(song)}
            onCreatePlaylist={createPlaylist}
            onDeletePlaylist={(id) => void removePlaylist(id)}
            onRenamePlaylist={(id, name) => void renamePlaylist(id, name)}
            onRemoveFromPlaylist={(playlistId, songId) => void removeFromPlaylist(playlistId, songId)}
            onReorderPlaylist={(playlistId, fromIndex, toIndex) => void reorderPlaylist(playlistId, fromIndex, toIndex)}
            onNavigate={(target) => selectSection(target)}
            onClearQueue={clearQueue}
            onRemoveQueueItem={removeQueueItem}
          />}

          {section === 'settings' && (
            <SettingsPanel
              language={language}
              quality={quality}
              autoplay={autoplay}
              user={user}
              authBusy={authBusy}
              authError={authError}
              onLanguage={changeLanguage}
              onQuality={changeQuality}
              onAutoplay={(next) => { setAutoplay(next); void saveSetting('autoplay', next) }}
              onSignOut={() => void handleSignOut()}
            />
          )}
          {statusNote && <p role="status" className="mt-5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs text-[#cbd1cd]">{statusNote}</p>}
          {notice && <p role="status" className="mt-5 rounded-xl border border-[#b5ef68]/15 bg-[#b5ef68]/[0.05] px-4 py-3 text-xs text-[#d9f6b5]">{notice}</p>}
          {libraryError && <div role="alert" className="mt-5 flex items-start gap-2 rounded-xl border border-rose-300/15 bg-rose-300/[0.05] p-3 text-xs leading-5 text-rose-100"><AlertCircle size={15} className="mt-0.5 shrink-0" /><span>{libraryError}</span><button type="button" onClick={() => setLibraryError('')} className="ml-auto text-rose-100/70">Dismiss</button></div>}
          {!libraryReady && <span className="sr-only" role="status">Loading browser library</span>}
        </div>
      </div>

      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-white/[0.08] bg-[#0b0e10]/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur-xl lg:hidden">
        {primaryNav.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => selectSection(id)} aria-current={section === id ? 'page' : undefined} className={'flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[9px] font-medium transition ' + (section === id ? 'text-[#c6f294]' : 'text-[#737b77] hover:text-[#e3e8e2]')}><Icon size={19} strokeWidth={section === id ? 2.2 : 1.7} /><span>{label === 'Your Library' ? 'Library' : label}</span></button>)}
      </nav>

      {currentSong && (
        <PlayerBar
          song={currentSong}
        streamUrl={streamUrl}
        loading={streamLoading}
        error={streamError}
        playToken={playToken}
        replayToken={replayToken}
        initialSeek={initialSeek}
        volume={volume}
        quality={quality}
        shuffle={shuffle}
        repeat={repeat}
        canPrevious={canPrevious}
        canNext={canNext}
        queue={queue}
        currentIndex={currentIndex}
        onRetry={(bypassCache) => { if (currentIndex !== null) void resolveTrack(queue, currentIndex, quality, false, Boolean(bypassCache), false) }}
        onPrevious={previousTrack}
        onNext={nextTrack}
        onEnded={() => void handleEnded()}
        onPlaySimilar={(song) => void playSimilar(song)}
        onQueueItem={jumpTo}
        onClearQueue={clearQueue}
        onRemoveQueueItem={removeQueueItem}
        onStarted={() => void onStarted()}
        onInitialSeekConsumed={() => setInitialSeek(null)}
        onPositionChange={(pos) => {
          playbackPositionRef.current = pos
          saveQuickPosition(userIdRef.current, pos, currentSongRef.current?.id ?? null)
          if (Date.now() - lastSessionSaveRef.current >= 5000) {
            void persistSessionNow()
          }
        }}
        onPrefetchNext={() => {
          const step = planNext(readTransport())
          if (step.type === 'goto') {
            const nextSong = queueRef.current[step.index]
            if (nextSong?.id) void prefetchSongDetails(nextSong.id).catch(() => undefined)
          }
        }}
        onVolumeChange={(nextVolume) => { setVolume(nextVolume); void saveSetting('volume', nextVolume) }}
        onQualityChange={changeQuality}
        onShuffleToggle={() => setShuffle((value) => !value)}
        onRepeatCycle={() => setRepeat((value) => value === 'off' ? 'all' : value === 'all' ? 'one' : 'off')}
        />
      )}
    </main>
  )
}

function Brand({ onHome, compact = false }: { onHome: () => void; compact?: boolean }) {
  return <button type="button" onClick={onHome} aria-label="Raaga home" className={'flex items-center gap-3 text-left ' + (compact ? '' : 'px-2')}>
    <img src="/app-icon.svg" alt="" className="size-10 shrink-0 rounded-2xl shadow-[0_8px_30px_rgba(255,46,147,.2)]" />
    <span><span className="block text-[17px] font-bold tracking-[-0.04em]">VYBEON</span><span className="block text-[8px] font-semibold uppercase tracking-[0.23em] text-[#727a78]">Feel every frequency.</span></span>
  </button>
}

function NavButton({ active, label, icon: Icon, onClick, count }: { active: boolean; label: string; icon: LucideIcon; onClick: () => void; count?: number }) {
  return <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined} className={'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition duration-200 ' + (active ? 'bg-[#b5ef68]/[0.11] text-[#d9f6b5]' : 'text-[#858d89] hover:bg-white/[0.045] hover:text-[#f2f5f1]')}>
    <Icon size={17} strokeWidth={active ? 2.2 : 1.8} /><span>{label}</span>{count !== undefined && <span className="ml-auto rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] tabular-nums text-[#9ba39f]">{count}</span>}
  </button>
}

function SettingsPanel({
  language, quality, autoplay, user, authBusy, authError,
  onLanguage, onQuality, onAutoplay, onSignOut,
}: {
  language: string
  quality: Quality
  autoplay: boolean
  user: User | null
  authBusy: boolean
  authError: string
  onLanguage: (value: string) => void
  onQuality: (value: Quality) => void
  onAutoplay: (value: boolean) => void
  onSignOut: () => void
}) {
  const options = ['All languages', 'Tamil', 'Hindi', 'Telugu', 'Malayalam', 'Kannada', 'Punjabi', 'Bengali', 'Marathi']
  return <section className="rounded-[28px] border border-white/[0.07] bg-[#111517] p-5 shadow-2xl shadow-black/10 sm:p-8">
    <p className="text-[10px] font-semibold uppercase tracking-[0.19em] text-[#7d8581]">This device</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">Listening preferences</h2>
    <div className="mt-7 max-w-2xl space-y-6">
      <label className="block"><span className="mb-2 block text-xs font-medium text-[#cbd1cd]">Preferred discovery language</span><select value={language} onChange={(event) => onLanguage(event.currentTarget.value)} className="w-full max-w-sm rounded-xl border border-white/10 bg-[#10161e] px-3 py-3 text-xs text-slate-300 outline-none focus:border-[#b5ef68]/40">{options.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="block"><span className="mb-2 block text-xs font-medium text-[#cbd1cd]">Default stream quality</span><select value={quality} onChange={(event) => onQuality(event.currentTarget.value as Quality)} className="w-full max-w-sm rounded-xl border border-white/10 bg-[#10161e] px-3 py-3 text-xs text-slate-300 outline-none focus:border-[#b5ef68]/40"><option value="96kbps">96 kbps</option><option value="160kbps">160 kbps</option><option value="320kbps">320 kbps</option></select></label>
      <label className="flex max-w-sm cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161e] px-4 py-3">
        <span><span className="block text-xs font-medium text-[#cbd1cd]">Autoplay similar songs</span><span className="mt-0.5 block text-[11px] text-[#7d8581]">Play recommendations when the queue ends</span></span>
        <input type="checkbox" checked={autoplay} onChange={(event) => onAutoplay(event.currentTarget.checked)} className="size-4 accent-[#b5ef68]" />
      </label>
      {isSupabaseConfigured && user && (
        <div className="max-w-sm rounded-2xl border border-white/10 bg-[#10161e] p-4">
          <p className="text-xs font-medium text-[#cbd1cd]">Account</p>
          <div className="mt-3 space-y-3">
            <p className="text-xs font-semibold text-[#f3f4ef]">{user.email}</p>
            <button type="button" disabled={authBusy} onClick={onSignOut} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-medium text-[#f3f4ef] hover:bg-white/[0.1] disabled:opacity-50"><LogOut size={14} /> {authBusy ? 'Signing out...' : 'Sign out'}</button>
          </div>
          {authError && <p role="alert" className="mt-3 text-xs text-rose-200">{authError}</p>}
        </div>
      )}
      <p className="max-w-xl rounded-2xl border border-[#b5ef68]/10 bg-[#b5ef68]/[0.035] p-4 text-xs leading-5 text-[#87908b]">Favorites, playlists, recently played tracks, and preferences stay in IndexedDB. Stream URLs stay in memory and are resolved again when requested. Audio is not downloaded or stored offline.</p>
    </div>
  </section>
}

export default App

