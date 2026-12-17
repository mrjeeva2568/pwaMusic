import { Heart, ListPlus, ListMusic, Music2, Play } from 'lucide-react'
import { getArtwork, getArtistNames, type SaavnSong } from '../services/jiosaavn'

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
  return (
    <article className="group flex min-w-0 items-center gap-2.5 rounded-2xl border border-white/[0.055] bg-[#111517]/90 p-2.5 transition duration-200 hover:-translate-y-px hover:border-white/[0.13] hover:bg-[#171c1a] sm:gap-3">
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
        <button type="button" onClick={onAddToPlaylist} aria-label={'Add ' + song.name + ' to a playlist'} className="grid size-10 place-items-center rounded-xl text-[#89928d] transition hover:bg-white/[0.06] hover:text-[#d9f6b5]"><ListPlus size={18} /><span className="sr-only">Add to playlist</span></button>
        <button type="button" onClick={onAddToQueue} aria-label={'Add ' + song.name + ' to queue'} className="grid size-10 place-items-center rounded-xl text-[#89928d] transition hover:bg-white/[0.06] hover:text-[#d9f6b5]"><ListMusic size={17} /></button>
        <button type="button" onClick={onPlay} aria-label={'Play ' + song.name} className="grid size-10 place-items-center rounded-full bg-[#b5ef68] text-[#17220e] transition hover:scale-105 hover:bg-[#caf58f]"><Play size={15} fill="currentColor" className="ml-0.5" /></button>
      </div>
      <span className="sr-only">Result {index + 1}</span>
    </article>
  )
}
