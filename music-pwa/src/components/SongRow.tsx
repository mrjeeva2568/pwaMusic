import { useRef, useState } from 'react'
import { Heart, ListMusic, ListPlus, MoreVertical, Music2, Play } from 'lucide-react'
import { getArtwork, getArtistNames, type SaavnSong } from '../services/jiosaavn'
import { SongMenuSheet } from './SongMenuSheet'

interface SongRowProps {
  song: SaavnSong
  index: number
  isFavorite: boolean
  onPlay: () => void
  onFavorite: () => void
  onAddToQueue: () => void
  onAddToPlaylist: () => void
}

export function SongRow({ song, index, isFavorite, onPlay, onFavorite, onAddToQueue, onAddToPlaylist }: SongRowProps) {
  const artwork = getArtwork(song, '150x150')
  const [offsetX, setOffsetX] = useState(0)
  const [toast, setToast] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const swipedRef = useRef(false)

  function handleTouchStart(e: React.TouchEvent) {
    const t = e.touches[0]
    touchStartRef.current = { x: t.clientX, y: t.clientY }
    swipedRef.current = false
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (!touchStartRef.current) return
    const t = e.touches[0]
    const dx = t.clientX - touchStartRef.current.x
    const dy = t.clientY - touchStartRef.current.y
    if (dx > 12 && dx > Math.abs(dy) * 1.5) {
      setOffsetX(Math.min(96, dx))
    }
  }

  function handleTouchEnd() {
    if (offsetX >= 64 && !swipedRef.current) {
      swipedRef.current = true
      onAddToQueue()
      setToast(true)
      setTimeout(() => setToast(false), 1800)
    }
    setOffsetX(0)
    touchStartRef.current = null
  }

  return (
    <>
      <div className="relative overflow-hidden rounded-2xl">
        {offsetX > 8 && (
          <div
            className="absolute inset-y-0 left-0 flex items-center gap-2 rounded-2xl bg-emerald-500/90 px-4 text-xs font-semibold text-white"
            style={{ width: `${Math.max(offsetX + 16, 64)}px` }}
          >
            <ListMusic size={16} />
            <span>Queue</span>
          </div>
        )}

        <article
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{ transform: `translateX(${offsetX}px)` }}
          className="group relative flex min-w-0 items-center gap-2.5 rounded-2xl border border-white/[0.055] bg-[#111517]/95 p-2.5 transition-transform duration-150 hover:border-white/[0.13] hover:bg-[#171c1a] sm:gap-3"
        >
          <button type="button" onClick={onPlay} aria-label={'Play ' + song.name} className="relative size-12 shrink-0 overflow-hidden rounded-xl bg-[#202623] sm:size-[54px]">
            {artwork ? <img src={artwork} alt="" loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-105" /> : <Music2 className="m-auto mt-3 text-[#7c8580]" size={20} />}
            <span className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"><Play size={18} fill="currentColor" /></span>
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[13px] font-semibold text-[#f0f3ef] sm:text-sm">{song.name}</h3>
            <p className="mt-1 truncate text-[11px] text-[#a0a9a4] sm:text-xs">{getArtistNames(song)} <span className="px-1 text-[#606965]">·</span> {song.language || 'Indian music'}</p>
            <p className="mt-1 truncate text-[10px] text-[#747d78]">{song.album?.name || 'Single'}{song.duration ? ' · ' + Math.floor(song.duration / 60) + ':' + String(song.duration % 60).padStart(2, '0') : ''}</p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button type="button" onClick={onFavorite} aria-label={isFavorite ? 'Remove ' + song.name + ' from favorites' : 'Add ' + song.name + ' to favorites'} aria-pressed={isFavorite} className={'grid size-10 place-items-center rounded-xl transition ' + (isFavorite ? 'text-rose-300 hover:bg-rose-300/10' : 'text-[#89928d] hover:bg-white/[0.06] hover:text-rose-200')}><Heart size={17} fill={isFavorite ? 'currentColor' : 'none'} /></button>
            <button type="button" onClick={onAddToPlaylist} aria-label={'Add ' + song.name + ' to a playlist'} className="hidden sm:grid size-10 place-items-center rounded-xl text-[#89928d] transition hover:bg-white/[0.06] hover:text-[#d9f6b5]"><ListPlus size={18} /></button>
            <button type="button" onClick={onAddToQueue} aria-label={'Add ' + song.name + ' to queue'} className="hidden sm:grid size-10 place-items-center rounded-xl text-[#89928d] transition hover:bg-white/[0.06] hover:text-[#d9f6b5]"><ListMusic size={17} /></button>
            <button type="button" onClick={onPlay} aria-label={'Play ' + song.name} className="grid size-10 place-items-center rounded-full bg-[#b5ef68] text-[#17220e] transition hover:scale-105 hover:bg-[#caf58f]"><Play size={15} fill="currentColor" className="ml-0.5" /></button>
            <button type="button" onClick={() => setMenuOpen(true)} aria-label={'More options for ' + song.name} className="grid size-10 place-items-center rounded-xl text-[#89928d] transition hover:bg-white/[0.06] hover:text-white"><MoreVertical size={17} /></button>
          </div>
          <span className="sr-only">Result {index + 1}</span>
        </article>
      </div>

      {toast && (
        <div role="status" className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-emerald-500 px-4 py-2 text-xs font-semibold text-white shadow-lg">
          Added to Queue
        </div>
      )}

      {menuOpen && (
        <SongMenuSheet
          song={song}
          isFavorite={isFavorite}
          onClose={() => setMenuOpen(false)}
          onFavorite={onFavorite}
          onAddToQueue={onAddToQueue}
          onAddToPlaylist={onAddToPlaylist}
        />
      )}
    </>
  )
}
