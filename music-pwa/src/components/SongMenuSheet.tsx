import { useState } from 'react'
import {
  Check,
  Heart,
  Info,
  ListMusic,
  ListPlus,
  Music2,
  Share2,
  X,
} from 'lucide-react'
import { getArtwork, getArtistNames, type SaavnSong } from '../services/jiosaavn'

interface SongMenuSheetProps {
  song: SaavnSong
  isFavorite: boolean
  onClose: () => void
  onFavorite: () => void
  onAddToQueue: () => void
  onAddToPlaylist: () => void
}

export function SongMenuSheet({
  song,
  isFavorite,
  onClose,
  onFavorite,
  onAddToQueue,
  onAddToPlaylist,
}: SongMenuSheetProps) {
  const [notice, setNotice] = useState('')
  const [showCredits, setShowCredits] = useState(false)
  const artwork = getArtwork(song, '150x150')

  async function handleShare() {
    const text = `${song.name} — ${getArtistNames(song)}`
    try {
      if (navigator.share) {
        await navigator.share({ title: song.name, text })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text)
      }
      setNotice('Song details copied / shared')
    } catch {
      // User cancelled share
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Options for ${song.name}`}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl border-t border-white/10 bg-[#14171a] px-5 pb-8 pt-3 text-[#f3f4ef] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />

        <div className="flex items-center gap-3 border-b border-white/[0.08] pb-4">
          <div className="size-12 shrink-0 overflow-hidden rounded-xl bg-[#202623]">
            {artwork ? (
              <img src={artwork} alt="" className="size-full object-cover" />
            ) : (
              <Music2 className="m-auto mt-3 text-[#7c8580]" size={20} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold">{song.name}</h3>
            <p className="truncate text-xs text-[#9aa39e]">
              {getArtistNames(song)} · {song.album?.name || 'Single'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="grid size-9 place-items-center rounded-full text-[#8d9692] hover:bg-white/[0.06] hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {notice && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
            <Check size={14} />
            <span>{notice}</span>
          </div>
        )}

        {showCredits ? (
          <div className="mt-4 space-y-2 rounded-2xl bg-white/[0.04] p-4 text-xs text-[#cbd1cd]">
            <p><span className="text-[#8d9692]">Title:</span> {song.name}</p>
            <p><span className="text-[#8d9692]">Artists:</span> {getArtistNames(song)}</p>
            <p><span className="text-[#8d9692]">Album:</span> {song.album?.name || 'Single'}</p>
            <p><span className="text-[#8d9692]">Language:</span> {song.language || 'Unknown'}</p>
            <button
              type="button"
              onClick={() => setShowCredits(false)}
              className="mt-2 text-[#b5ef68] hover:underline"
            >
              Back to options
            </button>
          </div>
        ) : (
          <div className="mt-3 max-h-[55vh] space-y-1 overflow-y-auto">
            <MenuOption icon={<Share2 size={18} />} label="Share Song" onClick={() => void handleShare()} />
            <MenuOption
              icon={<Heart size={18} className={isFavorite ? 'text-rose-300' : ''} fill={isFavorite ? 'currentColor' : 'none'} />}
              label={isFavorite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
              onClick={() => { onFavorite(); onClose() }}
            />
            <MenuOption
              icon={<ListPlus size={18} />}
              label="Add to Playlist"
              onClick={() => { onAddToPlaylist(); onClose() }}
            />
            <MenuOption
              icon={<ListMusic size={18} />}
              label="Add to Queue"
              onClick={() => { onAddToQueue(); onClose() }}
            />
            <MenuOption
              icon={<Info size={18} />}
              label="View Song Credits"
              onClick={() => setShowCredits(true)}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function MenuOption({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3.5 rounded-xl px-3 py-3 text-left text-sm font-medium text-[#e3e8e2] transition hover:bg-white/[0.06]"
    >
      <span className="text-[#9aa39e]">{icon}</span>
      <span>{label}</span>
    </button>
  )
}
