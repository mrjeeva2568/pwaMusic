import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, AudioLines, Check, Clock3, Heart, Library, ListMusic, Music2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { SongRow } from './SongRow'
import type { SaavnSong } from '../services/jiosaavn'
import type { LibrarySong, RecentSong, UserPlaylist } from '../storage/library'

export type LibrarySection = 'library' | 'favorites' | 'playlists' | 'recent' | 'queue'

interface LibraryPageProps {
  section: LibrarySection
  favorites: LibrarySong[]
  playlists: UserPlaylist[]
  recent: RecentSong[]
  queue: SaavnSong[]
  currentIndex: number | null
  selectedPlaylistId: string | null
  onSelectPlaylist: (id: string | null) => void
  isFavorite: (song: SaavnSong) => boolean
  onPlay: (songs: SaavnSong[], index: number) => void
  onFavorite: (song: SaavnSong) => void
  onQueue: (song: SaavnSong) => void
  onAdd: (song: SaavnSong) => void
  onCreatePlaylist: (name: string) => Promise<UserPlaylist>
  onDeletePlaylist: (id: string) => void
  onRenamePlaylist: (id: string, name: string) => void
  onRemoveFromPlaylist: (playlistId: string, songId: string) => void
  onReorderPlaylist: (playlistId: string, fromIndex: number, toIndex: number) => void
  onNavigate: (section: 'favorites' | 'playlists' | 'recent' | 'queue') => void
  onClearQueue: () => void
  onRemoveQueueItem: (index: number) => void
}

function toSong(item: LibrarySong): SaavnSong {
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

export function LibraryPage(props: LibraryPageProps) {
  const [name, setName] = useState('')
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmClearQueue, setConfirmClearQueue] = useState(false)
  const [favSort, setFavSort] = useState<'default' | 'title' | 'artist'>('default')
  const recentSongs = props.recent.map(toSong)
  const favoriteSongs = props.favorites
    .map(toSong)
    .sort((a, b) => {
      if (favSort === 'title') return a.name.localeCompare(b.name)
      if (favSort === 'artist') {
        const artistA = a.artists?.primary?.[0]?.name ?? ''
        const artistB = b.artists?.primary?.[0]?.name ?? ''
        return artistA.localeCompare(artistB)
      }
      return 0
    })

  function renderSong(song: SaavnSong, index: number, songs: SaavnSong[]) {
    return <SongRow key={song.id + '-' + index} song={song} index={index} isFavorite={props.isFavorite(song)} onPlay={() => props.onPlay(songs, index)} onFavorite={() => props.onFavorite(song)} onAddToQueue={() => props.onQueue(song)} onAddToPlaylist={() => props.onAdd(song)} />
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    await props.onCreatePlaylist(name.trim())
    setName('')
  }

  if (props.section === 'library') {
    return <div className="space-y-8 animate-fade-in">
      <PageHeading eyebrow="Your collection" title="Your Library" subtitle="Your saved music and listening history, kept on this device." icon={<Library size={18} />} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <LibraryTile title="Favorites" count={props.favorites.length} icon={<Heart size={18} />} tint="rose" onClick={() => props.onNavigate('favorites')} />
        <LibraryTile title="Playlists" count={props.playlists.length} icon={<ListMusic size={18} />} tint="lime" onClick={() => props.onNavigate('playlists')} />
        <LibraryTile title="Recently played" count={props.recent.length} icon={<Clock3 size={18} />} tint="blue" onClick={() => props.onNavigate('recent')} />
        <LibraryTile title="Play queue" count={props.queue.length} icon={<AudioLines size={18} />} tint="amber" onClick={() => props.onNavigate('queue')} />
      </div>
      {recentSongs.length > 0 ? <Panel title="Pick up where you left off" eyebrow="Recently played" icon={<Clock3 size={16} />} side={<button type="button" onClick={() => props.onNavigate('recent')} className="inline-flex items-center gap-1 text-[11px] text-[#b5ef68]">See all <ArrowRight size={13} /></button>}>
        <div className="space-y-2">{recentSongs.slice(0, 5).map((song, index) => renderSong(song, index, recentSongs))}</div>
      </Panel> : <Empty title="Your music space is ready" body="Like tracks, create playlists, and play songs to build your library." />}
    </div>
  }

  if (props.section === 'favorites') {
    return <div className="animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeading eyebrow="Your collection" title="Favorites" subtitle="Songs you want to return to." icon={<Heart size={18} />} />
        {favoriteSongs.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-[#8d9692]">
            <span>Sort:</span>
            <select value={favSort} onChange={(e) => setFavSort(e.currentTarget.value as 'default' | 'title' | 'artist')} className="rounded-xl border border-white/10 bg-[#10161e] px-3 py-2 text-xs text-slate-300 outline-none focus:border-[#b5ef68]/40">
              <option value="default">Recently added</option>
              <option value="title">Title (A–Z)</option>
              <option value="artist">Artist (A–Z)</option>
            </select>
          </label>
        )}
      </div>
      {favoriteSongs.length ? <div className="mt-6 space-y-2">{favoriteSongs.map((song, index) => renderSong(song, index, favoriteSongs))}</div> : <Empty title="Your favorites are waiting" body="Tap the heart beside a song to keep it here." />}
    </div>
  }

  if (props.section === 'recent') {
    return <div className="animate-fade-in"><PageHeading eyebrow="Your listening history" title="Recently played" subtitle="Your latest browser listening sessions." icon={<Clock3 size={18} />} />{recentSongs.length ? <div className="mt-6 space-y-2">{recentSongs.map((song, index) => renderSong(song, index, recentSongs))}</div> : <Empty title="Nothing played yet" body="Tracks you play in this browser appear here." />}</div>
  }

  if (props.section === 'queue') {
    return <Panel title="Up next" eyebrow="Playback queue" icon={<AudioLines size={17} />} side={props.queue.length > 0 ? (confirmClearQueue ? <div className="flex items-center gap-2"><span className="text-[11px] text-rose-200">Clear all?</span><button type="button" onClick={() => { props.onClearQueue(); setConfirmClearQueue(false) }} className="rounded-lg bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/30">Confirm</button><button type="button" onClick={() => setConfirmClearQueue(false)} className="rounded-lg px-2 py-1.5 text-[11px] text-[#8b948f] hover:text-white">Cancel</button></div> : <button type="button" onClick={() => setConfirmClearQueue(true)} className="rounded-lg px-3 py-2 text-[11px] text-[#8b948f] transition hover:bg-white/[0.05] hover:text-white">Clear queue</button>) : undefined}>
      {props.queue.length ? <div className="space-y-2">{props.queue.map((song, index) => <div key={song.id + '-' + index} className="flex items-center gap-2">
        <div className={'min-w-0 flex-1 rounded-xl ' + (props.currentIndex === index ? 'ring-1 ring-[#b5ef68]/30' : '')}>{renderSong(song, index, props.queue)}</div>
        {props.currentIndex === index ? <span className="hidden shrink-0 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#b5ef68] sm:block">Playing</span> : <button type="button" onClick={() => props.onRemoveQueueItem(index)} aria-label={'Remove ' + song.name + ' from queue'} className="grid size-10 shrink-0 place-items-center rounded-xl text-[#737b77] transition hover:bg-rose-300/10 hover:text-rose-200"><X size={16} /></button>}
      </div>)}</div> : <Empty title="The queue is empty" body="Add tracks from songs, albums, artists, or playlists." />}
    </Panel>
  }

  return <div className="animate-fade-in">
    <PageHeading eyebrow="Saved in this browser" title="Playlists" subtitle="Make a soundtrack for every mood." icon={<ListMusic size={18} />} />
    <form onSubmit={(event) => void create(event)} className="my-6 flex max-w-xl gap-2 rounded-2xl border border-white/[0.08] bg-[#111517] p-2">
      <label className="sr-only" htmlFor="new-playlist">New playlist name</label>
      <input id="new-playlist" value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Name a playlist" className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-[#707975] focus-visible:outline-none" />
      <button type="submit" disabled={!name.trim()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#b5ef68] px-4 text-xs font-bold text-[#17220e] transition hover:bg-[#caf58f] disabled:opacity-40"><Plus size={16} /> Create</button>
    </form>
    {!props.playlists.length && <Empty title="Make a playlist" body="Create one here, or use Add on any song to start a list." />}
    <div className="space-y-3">{props.playlists.map((playlist) => {
      const songs = playlist.songs.map(toSong)
      const selected = props.selectedPlaylistId === playlist.id
      const editing = editingPlaylistId === playlist.id
      const confirmingDelete = confirmDeleteId === playlist.id
      return <section key={playlist.id} className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111517] transition hover:border-white/[0.12]">
        <div className="flex items-center gap-3 p-3 sm:p-4">
          {editing ? (
            <form onSubmit={(e) => { e.preventDefault(); if (editingName.trim()) { props.onRenamePlaylist(playlist.id, editingName.trim()); setEditingPlaylistId(null) } }} className="flex min-w-0 flex-1 items-center gap-2">
              <input value={editingName} onChange={(e) => setEditingName(e.currentTarget.value)} aria-label="Rename playlist" autoFocus className="min-w-0 flex-1 rounded-lg border border-[#b5ef68]/40 bg-[#0b0e10] px-3 py-1.5 text-sm outline-none" />
              <button type="submit" aria-label="Save playlist name" className="grid size-9 place-items-center rounded-lg bg-[#b5ef68] text-[#17220e]"><Check size={15} /></button>
              <button type="button" onClick={() => setEditingPlaylistId(null)} aria-label="Cancel rename" className="grid size-9 place-items-center rounded-lg text-[#8b948f] hover:text-white"><X size={15} /></button>
            </form>
          ) : (
            <button type="button" onClick={() => props.onSelectPlaylist(selected ? null : playlist.id)} aria-expanded={selected} className="min-w-0 flex-1 text-left"><h3 className="truncate text-sm font-semibold">{playlist.name}</h3><p className="mt-1 text-[11px] text-[#7e8782]">{playlist.songs.length} saved tracks · IndexedDB</p></button>
          )}
          {!editing && (
            <>
              <button type="button" onClick={() => props.onSelectPlaylist(selected ? null : playlist.id)} className="min-h-10 rounded-xl border border-white/[0.09] px-3 text-[11px] text-[#aab2ae] transition hover:border-[#b5ef68]/30 hover:text-[#d9f6b5]">{selected ? 'Close' : 'Open'}</button>
              <button type="button" onClick={() => { setEditingPlaylistId(playlist.id); setEditingName(playlist.name) }} aria-label={'Rename playlist ' + playlist.name} className="grid size-10 place-items-center rounded-xl text-[#727a76] transition hover:bg-white/[0.05] hover:text-white"><Pencil size={14} /></button>
              {confirmingDelete ? (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => { props.onDeletePlaylist(playlist.id); setConfirmDeleteId(null) }} className="rounded-lg bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/30">Delete</button>
                  <button type="button" onClick={() => setConfirmDeleteId(null)} className="rounded-lg px-2 py-1.5 text-[11px] text-[#8b948f] hover:text-white">Cancel</button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmDeleteId(playlist.id)} aria-label={'Delete playlist ' + playlist.name} className="grid size-10 place-items-center rounded-xl text-[#727a76] transition hover:bg-rose-300/10 hover:text-rose-200"><Trash2 size={15} /></button>
              )}
            </>
          )}
        </div>
        {selected && (songs.length ? <div className="space-y-2 border-t border-white/[0.06] p-3 sm:p-4">{songs.map((song, index) => (
          <div key={song.id + '-' + index} className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">{renderSong(song, index, songs)}</div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button type="button" disabled={index === 0} onClick={() => props.onReorderPlaylist(playlist.id, index, index - 1)} aria-label={'Move ' + song.name + ' up'} className="grid size-8 place-items-center rounded-lg text-[#737b77] transition hover:bg-white/[0.05] hover:text-white disabled:opacity-25"><ArrowUp size={14} /></button>
              <button type="button" disabled={index === songs.length - 1} onClick={() => props.onReorderPlaylist(playlist.id, index, index + 1)} aria-label={'Move ' + song.name + ' down'} className="grid size-8 place-items-center rounded-lg text-[#737b77] transition hover:bg-white/[0.05] hover:text-white disabled:opacity-25"><ArrowDown size={14} /></button>
              <button type="button" onClick={() => props.onRemoveFromPlaylist(playlist.id, song.id)} aria-label={'Remove ' + song.name + ' from playlist'} className="grid size-8 place-items-center rounded-lg text-[#737b77] transition hover:bg-rose-300/10 hover:text-rose-200"><X size={14} /></button>
            </div>
          </div>
        ))}</div> : <p className="border-t border-white/[0.06] px-4 py-7 text-center text-xs text-[#707975]">No songs in this playlist yet.</p>)}
      </section>
    })}</div>
  </div>
}

function PageHeading({ eyebrow, title, subtitle, icon }: { eyebrow: string; title: string; subtitle: string; icon: ReactNode }) {
  return <div className="flex items-end justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#87908b]">{eyebrow}</p><h1 className="mt-2 flex items-center gap-2 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">{icon}{title}</h1><p className="mt-2 text-sm text-[#8d9692]">{subtitle}</p></div></div>
}

function LibraryTile({ title, count, icon, tint, onClick }: { title: string; count: number; icon: ReactNode; tint: string; onClick: () => void }) {
  const colors: Record<string, string> = {
    rose: 'from-rose-400/20 to-[#27171a] text-rose-200',
    lime: 'from-[#b5ef68]/20 to-[#1b2414] text-[#d9f6b5]',
    blue: 'from-sky-300/20 to-[#141f27] text-sky-200',
    amber: 'from-amber-300/20 to-[#292117] text-amber-100',
  }
  return <button type="button" onClick={onClick} className={'group flex min-h-28 flex-col justify-between rounded-2xl border border-white/[0.07] bg-gradient-to-br p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-white/[0.15] ' + colors[tint]}><span className="flex items-center justify-between">{icon}<span className="text-xs tabular-nums opacity-70">{count}</span></span><span className="text-sm font-semibold">{title}</span></button>
}

function Panel({ title, eyebrow, icon, side, children }: { title: string; eyebrow: string; icon: ReactNode; side?: ReactNode; children: ReactNode }) {
  return <section className="rounded-[26px] border border-white/[0.07] bg-[#111517] p-4 shadow-xl shadow-black/10 sm:p-6"><div className="mb-5 flex items-end justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.19em] text-[#7d8581]">{eyebrow}</p><h2 className="mt-1 flex items-center gap-2 text-lg font-semibold sm:text-xl">{icon}{title}</h2></div>{side}</div>{children}</section>
}

function Empty({ title, body }: { title: string; body: string }) {
  return <div className="rounded-2xl border border-dashed border-white/[0.1] px-5 py-12 text-center"><div className="mx-auto grid size-11 place-items-center rounded-2xl bg-white/[0.04] text-[#7b8580]"><Music2 size={19} /></div><h3 className="mt-3 text-sm font-semibold text-[#d7dcd8]">{title}</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[#7e8782]">{body}</p></div>
}

