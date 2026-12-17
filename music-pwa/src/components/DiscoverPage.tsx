import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, ChevronRight, Disc3, Languages, LoaderCircle, Music2, Search, Sparkles, UserRound, X } from 'lucide-react'
import {
  getAlbumDetails, getArtistDetails, getArtwork, getPlaylistDetails,
  searchAlbumsPage, searchArtistsPage, searchPlaylistsPage, searchSongsPage,
  type SaavnAlbum, type SaavnArtist, type SaavnPlaylist, type SaavnSong, type SearchCategory,
} from '../services/jiosaavn'
import type { LibrarySong, RecentSong } from '../storage/library'
import { SongRow } from './SongRow'

interface Collection {
  kind: 'album' | 'artist' | 'playlist'
  title: string
  description: string
  artwork?: string
  songs: SaavnSong[]
  albums: SaavnAlbum[]
  artist?: SaavnArtist
}

interface DiscoverPageProps {
  mode: 'home' | 'search'
  language: string
  recent: RecentSong[]
  favorites: LibrarySong[]
  onLanguageChange: (language: string) => void
  isFavorite: (song: SaavnSong) => boolean
  onPlay: (songs: SaavnSong[], index: number) => void
  onFavorite: (song: SaavnSong) => void
  onQueue: (song: SaavnSong) => void
  onPlaylist: (song: SaavnSong) => void
}

const languages = ['All languages', 'Tamil', 'Hindi', 'Telugu', 'Malayalam', 'Kannada', 'Punjabi', 'Bengali', 'Marathi']
const categories: Array<{ value: SearchCategory; label: string }> = [
  { value: 'songs', label: 'Songs' },
  { value: 'albums', label: 'Albums' },
  { value: 'artists', label: 'Artists' },
  { value: 'playlists', label: 'Playlists' },
]

export function DiscoverPage(props: DiscoverPageProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<SearchCategory>('songs')
  const [songs, setSongs] = useState<SaavnSong[]>([])
  const [albums, setAlbums] = useState<SaavnAlbum[]>([])
  const [artists, setArtists] = useState<SaavnArtist[]>([])
  const [playlists, setPlaylists] = useState<SaavnPlaylist[]>([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [hasSearched, setHasSearched] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [homeSongs, setHomeSongs] = useState<SaavnSong[]>([])
  const [homeAlbums, setHomeAlbums] = useState<SaavnAlbum[]>([])
  const [homeArtists, setHomeArtists] = useState<SaavnArtist[]>([])
  const [homeLoading, setHomeLoading] = useState(false)
  const [homeError, setHomeError] = useState('')
  const [collection, setCollection] = useState<Collection | null>(null)
  const [collectionBusy, setCollectionBusy] = useState(false)
  const [collectionError, setCollectionError] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const latestSearch = useRef(0)
  const searchController = useRef<AbortController | null>(null)
  const collectionSequence = useRef(0)
  const collectionRequest = useRef<{ key: string; id: number; controller: AbortController } | null>(null)

  async function search(term: string, kind: SearchCategory, nextPage = 0, append = false) {
    if (!term.trim()) {
      searchController.current?.abort()
      latestSearch.current += 1
      setLoading(false)
      setLoadingMore(false)
      setError('Enter a song, album, artist, or playlist to search.')
      return
    }

    searchController.current?.abort()
    if (!append) {
      collectionRequest.current?.controller.abort()
      collectionRequest.current = null
      collectionSequence.current += 1
      setCollectionBusy(false)
      setCollection(null)
    }
    const searchId = ++latestSearch.current
    const controller = new AbortController()
    searchController.current = controller
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError('')
    setHasSearched(true)
    try {
      if (kind === 'songs') {
        const res = await searchSongsPage(term.trim(), nextPage, controller.signal)
        if (searchId === latestSearch.current) {
          setSongs((prev) => append ? [...prev, ...res.results] : res.results)
          setTotal(res.total)
          setPage(nextPage)
        }
      }
      if (kind === 'albums') {
        const res = await searchAlbumsPage(term.trim(), nextPage, controller.signal)
        if (searchId === latestSearch.current) {
          setAlbums((prev) => append ? [...prev, ...res.results] : res.results)
          setTotal(res.total)
          setPage(nextPage)
        }
      }
      if (kind === 'artists') {
        const res = await searchArtistsPage(term.trim(), nextPage, controller.signal)
        if (searchId === latestSearch.current) {
          setArtists((prev) => append ? [...prev, ...res.results] : res.results)
          setTotal(res.total)
          setPage(nextPage)
        }
      }
      if (kind === 'playlists') {
        const res = await searchPlaylistsPage(term.trim(), nextPage, controller.signal)
        if (searchId === latestSearch.current) {
          setPlaylists((prev) => append ? [...prev, ...res.results] : res.results)
          setTotal(res.total)
          setPage(nextPage)
        }
      }
    } catch (reason) {
      if (controller.signal.aborted || searchId !== latestSearch.current) return
      setError(reason instanceof Error ? reason.message : 'Search failed. Check the API connection and try again.')
      if (!append) {
        if (kind === 'songs') setSongs([])
        if (kind === 'albums') setAlbums([])
        if (kind === 'artists') setArtists([])
        if (kind === 'playlists') setPlaylists([])
        setTotal(0)
      }
    } finally {
      if (searchId === latestSearch.current) {
        searchController.current = null
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const langTerm = props.language === 'All languages' ? 'Indian' : props.language
    setHomeLoading(true)
    setHomeError('')
    void Promise.all([
      searchSongsPage(langTerm + ' trending', 0, controller.signal),
      searchAlbumsPage(langTerm + ' hits', 0, controller.signal),
      searchArtistsPage(langTerm, 0, controller.signal),
    ]).then(([songRes, albumRes, artistRes]) => {
      if (controller.signal.aborted) return
      setHomeSongs(songRes.results.slice(0, 10))
      setHomeAlbums(albumRes.results.slice(0, 8))
      setHomeArtists(artistRes.results.slice(0, 8))
    }).catch((reason) => {
      if (controller.signal.aborted) return
      setHomeError(reason instanceof Error ? reason.message : 'Could not load discovery feed.')
    }).finally(() => {
      if (!controller.signal.aborted) setHomeLoading(false)
    })
    return () => {
      controller.abort()
    }
  }, [props.language])

  useEffect(() => {
    return () => {
      latestSearch.current += 1
      collectionSequence.current += 1
      searchController.current?.abort()
      collectionRequest.current?.controller.abort()
    }
  }, [])

  useEffect(() => {
    if (props.mode === 'search') searchInput.current?.focus({ preventScroll: true })
  }, [props.mode])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await search(query, category)
  }

  async function chooseLanguage(nextLanguage: string) {
    props.onLanguageChange(nextLanguage)
    if (props.mode === 'search' || hasSearched) {
      const term = nextLanguage === 'All languages' ? 'Indian music' : nextLanguage + ' songs'
      setQuery(term)
      setCategory('songs')
      await search(term, 'songs')
    }
  }

  async function openAlbum(item: SaavnAlbum) {
    if (!item.id) return
    const request = beginCollectionRequest('album:' + item.id)
    if (!request) return
    setCollectionBusy(true)
    setCollectionError('')
    setCollection({ kind: 'album', title: item.name, description: item.description || item.language || 'Album', artwork: getArtwork(item), songs: [], albums: [] })
    try {
      const details = await getAlbumDetails(item.id, request.controller.signal)
      if (request.id !== collectionSequence.current) return
      setCollection({
        kind: 'album',
        title: details.name || item.name,
        description: [details.year, details.language, details.description].filter(Boolean).join(' · ') || 'JioSaavn album',
        artwork: getArtwork(details) || getArtwork(item),
        songs: details.songs ?? [],
        albums: [],
      })
    } catch (reason) {
      if (!request.controller.signal.aborted && request.id === collectionSequence.current) {
        setCollectionError(reason instanceof Error ? reason.message : 'Album details are unavailable right now.')
      }
    } finally {
      if (request.id === collectionSequence.current) {
        collectionRequest.current = null
        setCollectionBusy(false)
      }
    }
  }

  async function openArtist(item: SaavnArtist) {
    if (!item.id) return
    const request = beginCollectionRequest('artist:' + item.id)
    if (!request) return
    setCollectionBusy(true)
    setCollectionError('')
    setCollection({ kind: 'artist', title: item.name, description: item.role || 'Artist', artwork: getArtwork(item), songs: [], albums: [], artist: item })
    try {
      const details = await getArtistDetails(item.id, request.controller.signal)
      if (request.id !== collectionSequence.current) return
      const bio = details.bio?.find((entry) => entry.text)?.text
      setCollection({
        kind: 'artist',
        title: details.name || item.name,
        description: bio || details.dominantLanguage || details.role || 'Artist profile from JioSaavn',
        artwork: getArtwork(details) || getArtwork(item),
        songs: details.topSongs ?? details.singles ?? [],
        albums: details.topAlbums ?? [],
        artist: details,
      })
    } catch (reason) {
      if (!request.controller.signal.aborted && request.id === collectionSequence.current) {
        setCollectionError(reason instanceof Error ? reason.message : 'Artist details are unavailable right now.')
      }
    } finally {
      if (request.id === collectionSequence.current) {
        collectionRequest.current = null
        setCollectionBusy(false)
      }
    }
  }

  async function openPlaylist(item: SaavnPlaylist) {
    if (!item.id) return
    const request = beginCollectionRequest('playlist:' + item.id)
    if (!request) return
    setCollectionBusy(true)
    setCollectionError('')
    setCollection({ kind: 'playlist', title: item.name, description: item.language || 'Playlist', artwork: getArtwork(item), songs: [], albums: [] })
    try {
      const details = await getPlaylistDetails(item.id, request.controller.signal)
      if (request.id !== collectionSequence.current) return
      setCollection({
        kind: 'playlist',
        title: details.name || item.name,
        description: details.description || [details.language, details.songCount ? details.songCount + ' songs' : ''].filter(Boolean).join(' · '),
        artwork: getArtwork(details) || getArtwork(item),
        songs: details.songs ?? [],
        albums: [],
      })
    } catch (reason) {
      if (!request.controller.signal.aborted && request.id === collectionSequence.current) {
        setCollectionError(reason instanceof Error ? reason.message : 'Playlist details are unavailable right now.')
      }
    } finally {
      if (request.id === collectionSequence.current) {
        collectionRequest.current = null
        setCollectionBusy(false)
      }
    }
  }

  function beginCollectionRequest(key: string) {
    const current = collectionRequest.current
    if (current?.key === key && !current.controller.signal.aborted) return null
    current?.controller.abort()
    const controller = new AbortController()
    const id = ++collectionSequence.current
    collectionRequest.current = { key, id, controller }
    return { controller, id }
  }

  function closeCollection() {
    collectionSequence.current += 1
    collectionRequest.current?.controller.abort()
    collectionRequest.current = null
    setCollectionBusy(false)
    setCollectionError('')
    setCollection(null)
  }

  function songRow(song: SaavnSong, index: number, list: SaavnSong[]) {
    return <SongRow key={song.id + '-' + index} song={song} index={index} isFavorite={props.isFavorite(song)} onPlay={() => props.onPlay(list, index)} onFavorite={() => props.onFavorite(song)} onAddToQueue={() => props.onQueue(song)} onAddToPlaylist={() => props.onPlaylist(song)} />
  }

  function toSaavnSong(item: LibrarySong): SaavnSong {
    return {
      id: item.id,
      name: item.name,
      language: item.language,
      duration: item.duration,
      album: { id: item.albumId, name: item.albumName },
      artists: { primary: item.artists.split(/,\s*/).filter(Boolean).map((name) => ({ name })) },
      image: item.artwork ? [{ quality: '500x500', url: item.artwork }] : [],
    }
  }

  const activeResultsCount = category === 'songs'
    ? songs.length
    : category === 'albums'
      ? albums.length
      : category === 'artists'
        ? artists.length
        : playlists.length
  const hasMore = hasSearched && activeResultsCount > 0 && activeResultsCount < total
  const showHomeFeed = props.mode === 'home' && !hasSearched && !collection
  const recentSongs = props.recent.slice(0, 6).map(toSaavnSong)

  return (
    <>
      <section className={'relative overflow-hidden rounded-[28px] border border-white/[0.07] bg-[radial-gradient(ellipse_at_85%_0%,rgba(181,239,104,.13),transparent_35%),linear-gradient(135deg,#171d18,#101513_60%,#151b17)] ' + (props.mode === 'search' ? 'p-5 sm:p-7' : 'p-5 sm:p-8')}>
        <div className="relative z-10 max-w-3xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#b5ef68]/10 bg-[#b5ef68]/[0.05] px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-[#d9f6b5]/80"><Sparkles size={12} /> {props.mode === 'home' ? 'Your soundtrack starts here' : 'Search the JioSaavn catalog'}</div>
          <h1 className="max-w-xl text-3xl font-semibold leading-tight tracking-[-0.045em] sm:text-4xl">{props.mode === 'home' ? <>Find the sound that feels like <span className="text-[#b5ef68]">home.</span></> : 'What do you want to hear?'}</h1>
          <p className="mt-2 max-w-lg text-xs leading-5 text-slate-400 sm:text-sm">Explore music across Indian languages and stream available tracks in your browser. Playback depends on catalog and upstream stream availability.</p>
          <form onSubmit={(event) => void submit(event)} className="mt-5 flex max-w-2xl items-center gap-2 rounded-2xl border border-white/10 bg-[#080d12]/70 p-1.5 pl-3 focus-within:border-cyan-200/30">
            <Search size={16} className="shrink-0 text-slate-500" />
            <label className="sr-only" htmlFor="catalog-search">Search songs, albums, artists, and playlists</label>
            <input ref={searchInput} id="catalog-search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Songs, albums, artists..." className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-slate-600" />
            <button type="submit" disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#b5ef68] px-4 text-xs font-semibold text-[#17220e] transition hover:bg-[#caf58f] disabled:cursor-wait disabled:opacity-60">{loading ? <LoaderCircle size={14} className="animate-spin" /> : 'Search'}</button>
          </form>
        </div>
        <div className="pointer-events-none absolute -right-10 -top-12 hidden size-60 rounded-full border border-cyan-200/[0.05] sm:block" />
      </section>

      {props.mode === 'home' && <section className="mt-6"><div className="mb-3 flex items-end justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#78817b]">Start listening</p><h2 className="mt-1 text-lg font-semibold">Popular searches</h2></div><span className="text-[10px] text-[#68716b]">One tap to explore</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">{['Tamil hits', 'Hindi favorites', 'Telugu melodies', 'Malayalam mix', 'New releases'].map((term, index) => <button key={term} type="button" onClick={() => { setQuery(term); setCategory('songs'); void search(term, 'songs') }} className={'min-h-[76px] rounded-2xl border border-white/[0.07] bg-gradient-to-br p-3 text-left transition duration-200 hover:-translate-y-0.5 hover:border-white/[0.14] ' + ['from-[#614039]/60 to-[#1b1715]', 'from-[#394d33]/60 to-[#151a14]', 'from-[#3c415c]/60 to-[#171820]', 'from-[#394d4c]/60 to-[#141b19]', 'from-[#594d32]/60 to-[#1b1813]'][index]}><span className="block text-[10px] uppercase tracking-[0.15em] text-white/50">Explore</span><span className="mt-2 block text-sm font-semibold">{term}</span></button>)}</div></section>}

      <div className="mt-5 flex flex-wrap items-center gap-2" aria-label="Browse by language">
        <span className="mr-1 inline-flex shrink-0 items-center gap-1.5 text-[11px] text-slate-500"><Languages size={13} /> Language</span>
        <div className="no-scrollbar flex min-w-0 gap-2 overflow-x-auto pb-1">{languages.map((item) => <button key={item} type="button" onClick={() => void chooseLanguage(item)} aria-pressed={props.language === item} className={'shrink-0 rounded-full border px-3 py-1.5 text-[11px] transition ' + (props.language === item ? 'border-[#b5ef68]/30 bg-[#b5ef68]/[0.08] text-[#d9f6b5]' : 'border-white/[0.07] text-slate-500 hover:border-white/20 hover:text-slate-300')}>{item}</button>)}</div>
      </div>

      <section className="mt-7">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600">{props.mode === 'home' ? 'Made for your next listen' : 'Explore catalog'}</p><h2 className="mt-1 text-xl font-semibold">{collection ? collection.title : showHomeFeed ? 'Trending & Popular' : 'Search JioSaavn'}</h2></div>
          {!collection && hasSearched && total > 0 && <span className="text-[11px] text-slate-500">Showing {activeResultsCount} of {total.toLocaleString()} results</span>}
          {!collection && (!hasSearched || total === 0) && <span className="text-[10px] text-slate-600">Results depend on upstream availability</span>}
        </div>

        {!collection && !showHomeFeed && <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-white/[0.02] p-1" role="tablist" aria-label="Search category">
          {categories.map((item) => <button key={item.value} type="button" role="tab" aria-selected={category === item.value} onClick={() => { setCategory(item.value); if (query.trim()) void search(query, item.value) }} className={'shrink-0 rounded-lg px-3 py-2 text-xs transition ' + (category === item.value ? 'bg-white/[0.09] text-white' : 'text-slate-500 hover:text-slate-200')}>{item.label}</button>)}
        </div>}

        {(error || collectionError) && <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-300/15 bg-rose-300/[0.05] p-3 text-xs leading-5 text-rose-100"><AlertCircle size={15} className="shrink-0" /><span className="flex-1">{collectionError || error}</span>{error && query.trim() && <button type="button" onClick={() => void search(query, category)} className="rounded-lg border border-rose-200/20 px-2.5 py-1 text-[11px] font-medium hover:bg-rose-200/10">Retry</button>}<button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setCollectionError('') }}><X size={14} /></button></div>}
        {loading && <SearchSkeleton />}

        {collection ? (
          <div className="rounded-2xl border border-white/[0.06] bg-[#0d131a] p-4 sm:p-5">
            <div className="mb-5 flex items-center gap-4">
              <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/[0.05]">{collection.artwork ? <img src={collection.artwork} alt="" className="size-full object-cover" /> : collection.kind === 'artist' ? <UserRound size={24} className="text-slate-500" /> : <Disc3 size={24} className="text-slate-500" />}</div>
              <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-100/50">{collection.kind}</p><h3 className="truncate text-lg font-semibold">{collection.title}</h3><p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{collection.description}</p></div>
              <button type="button" onClick={closeCollection} className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-slate-400 hover:text-white">Back</button>
            </div>
            {collection.kind === 'artist' && collection.artist && <div className="mb-5 flex flex-wrap gap-2">
              {collection.artist.role && <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-400">{collection.artist.role}</span>}
              {collection.artist.dominantLanguage && <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-400">{collection.artist.dominantLanguage}</span>}
              {typeof collection.artist.followerCount === 'number' && collection.artist.followerCount > 0 && <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-400">{collection.artist.followerCount.toLocaleString()} followers</span>}
              {collection.artist.topSongs?.length ? <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-400">{collection.artist.topSongs.length} top songs</span> : null}
              {collection.artist.topAlbums?.length ? <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-400">{collection.artist.topAlbums.length} albums</span> : null}
              {collection.artist.availableLanguages?.filter(Boolean).slice(0, 6).map((item) => <span key={item} className="rounded-full border border-[#b5ef68]/10 bg-[#b5ef68]/[0.04] px-3 py-1.5 text-[10px] text-[#c7e7a5]">{item}</span>)}
            </div>}
            {collectionBusy && <div role="status" className="flex items-center gap-2 py-8 text-xs text-cyan-100"><LoaderCircle size={15} className="animate-spin" /> Loading details from JioSaavn...</div>}
            {!collectionBusy && !collection.songs.length && !collectionError && <p className="py-8 text-center text-xs text-slate-600">No tracks were returned for this item.</p>}
            {!collectionBusy && collection.songs.length > 0 && <div><h4 className="mb-3 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">{collection.kind === 'artist' ? 'Top songs' : collection.kind === 'album' ? 'Tracks' : 'Songs'}</h4><div className="space-y-2">{collection.songs.map((song, index) => songRow(song, index, collection.songs))}</div></div>}
            {collection.albums.length > 0 && <div className="mt-7"><h4 className="mb-3 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Albums</h4><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{collection.albums.map((album) => <button key={album.id} type="button" onClick={() => void openAlbum(album)} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.06] p-2 text-left hover:bg-white/[0.035]"><img src={getArtwork(album) || ''} alt="" className="size-11 rounded-lg bg-slate-800 object-cover" /><span className="min-w-0"><span className="block truncate text-xs font-medium">{album.name}</span><span className="mt-1 block truncate text-[10px] text-slate-600">{album.year || album.language || 'Album'}</span></span><ChevronRight size={14} className="ml-auto shrink-0 text-slate-600" /></button>)}</div></div>}
          </div>
        ) : showHomeFeed ? (
          <div className="space-y-8">
            {recentSongs.length > 0 && (
              <div>
                <h3 className="mb-3 text-sm font-semibold text-[#d7dcd8]">Recently played</h3>
                <div className="space-y-2">{recentSongs.map((song, index) => songRow(song, index, recentSongs))}</div>
              </div>
            )}
            {homeError && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-300/15 bg-rose-300/[0.05] p-3 text-xs text-rose-100"><AlertCircle size={15} className="shrink-0" /><span>{homeError}</span></div>}
            {homeLoading ? <SearchSkeleton /> : (
              <>
                {homeSongs.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-[#d7dcd8]">Trending songs</h3>
                    <div className="space-y-2">{homeSongs.map((song, index) => songRow(song, index, homeSongs))}</div>
                  </div>
                )}
                {homeAlbums.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-[#d7dcd8]">Popular albums</h3>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{homeAlbums.map((album) => <button key={album.id} type="button" onClick={() => void openAlbum(album)} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 text-left transition hover:border-cyan-200/20 hover:bg-white/[0.045]"><img src={getArtwork(album) || ''} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl bg-slate-800 object-cover" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{album.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{album.artists?.primary?.map((artist) => artist.name).join(', ') || album.language || 'Album'}</span></span><ChevronRight size={15} className="text-slate-600 group-hover:text-cyan-100" /></button>)}</div>
                  </div>
                )}
                {homeArtists.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-[#d7dcd8]">Popular artists</h3>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{homeArtists.map((artist) => <button key={artist.id} type="button" onClick={() => void openArtist(artist)} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 text-left transition hover:border-cyan-200/20 hover:bg-white/[0.045]"><div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-800 text-slate-500">{getArtwork(artist) ? <img src={getArtwork(artist)} alt="" loading="lazy" className="size-full object-cover" /> : <UserRound size={21} />}</div><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{artist.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{artist.role || artist.dominantLanguage || 'Artist'}</span></span><ChevronRight size={15} className="text-slate-600 group-hover:text-cyan-100" /></button>)}</div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : !hasSearched ? (
          <EmptyState title="Search JioSaavn" body="Type a song, album, artist, or playlist above to explore the catalog." />
        ) : category === 'songs' ? (
          <div className="space-y-2">{songs.map((song, index) => songRow(song, index, songs))}{!loading && !songs.length && !error && <EmptyState title="No songs found" body="Try another title or language. Not every track is available." />}</div>
        ) : category === 'albums' ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{albums.map((album) => <button key={album.id} type="button" onClick={() => void openAlbum(album)} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 text-left transition hover:border-cyan-200/20 hover:bg-white/[0.045]"><img src={getArtwork(album) || ''} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl bg-slate-800 object-cover" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{album.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{album.artists?.primary?.map((artist) => artist.name).join(', ') || album.language || 'Album'}</span><span className="mt-1 block text-[10px] text-slate-600">{album.year || album.language || 'Album'}</span></span><ChevronRight size={15} className="text-slate-600 group-hover:text-cyan-100" /></button>)}{!loading && !albums.length && !error && <EmptyState title="No albums found" body="Try another album or artist." />}</div>
        ) : category === 'artists' ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{artists.map((artist) => <button key={artist.id} type="button" onClick={() => void openArtist(artist)} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 text-left transition hover:border-cyan-200/20 hover:bg-white/[0.045]"><div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-800 text-slate-500">{getArtwork(artist) ? <img src={getArtwork(artist)} alt="" loading="lazy" className="size-full object-cover" /> : <UserRound size={21} />}</div><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{artist.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{artist.role || artist.dominantLanguage || 'Artist'}</span></span><ChevronRight size={15} className="text-slate-600 group-hover:text-cyan-100" /></button>)}{!loading && !artists.length && !error && <EmptyState title="No artists found" body="Try a different name or spelling." />}</div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{playlists.map((playlist) => <button key={playlist.id} type="button" onClick={() => void openPlaylist(playlist)} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 text-left transition hover:border-cyan-200/20 hover:bg-white/[0.045]"><img src={getArtwork(playlist) || ''} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl bg-slate-800 object-cover" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{playlist.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{playlist.language || 'JioSaavn playlist'}</span><span className="mt-1 block text-[10px] text-slate-600">{playlist.songCount ? playlist.songCount + ' tracks' : 'Playlist'}</span></span><ChevronRight size={15} className="text-slate-600 group-hover:text-cyan-100" /></button>)}{!loading && !playlists.length && !error && <EmptyState title="No playlists found" body="Try another theme or artist." />}</div>
        )}
        {!collection && hasMore && (
          <div className="mt-5 flex justify-center">
            <button type="button" disabled={loadingMore} onClick={() => void search(query, category, page + 1, true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 text-xs font-medium text-[#d7dcd8] transition hover:border-[#b5ef68]/30 hover:text-[#d9f6b5] disabled:opacity-50">
              {loadingMore ? <><LoaderCircle size={14} className="animate-spin" /> Loading more...</> : 'Load more'}
            </button>
          </div>
        )}
      </section>
    </>
  )
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className="rounded-2xl border border-dashed border-white/[0.08] px-5 py-10 text-center"><div className="mx-auto grid size-10 place-items-center rounded-xl bg-white/[0.035] text-slate-600"><Music2 size={18} /></div><h3 className="mt-3 text-sm font-medium text-slate-300">{title}</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-600">{body}</p></div>
}

function SearchSkeleton() {
  return <div role="status" aria-label="Loading search results" className="space-y-2 animate-pulse">
    <span className="sr-only">Searching JioSaavn...</span>
    {Array.from({ length: 5 }, (_, index) => <div key={index} className="flex items-center gap-3 rounded-2xl border border-white/[0.045] bg-[#111513] p-2.5">
      <div className="size-12 shrink-0 rounded-xl bg-white/[0.07] sm:size-[54px]" />
      <div className="min-w-0 flex-1"><div className="h-3 w-2/5 rounded bg-white/[0.07]" /><div className="mt-2 h-2.5 w-3/5 rounded bg-white/[0.045]" /><div className="mt-2 h-2 w-1/3 rounded bg-white/[0.035]" /></div>
      <div className="size-9 rounded-full bg-white/[0.055]" />
    </div>)}
  </div>
}

