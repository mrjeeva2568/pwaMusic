import type { LibrarySong, RecentSong } from '../storage/library'

export interface ListeningStats {
  totalPlays: number
  estimatedMinutes: number
  favoritesCount: number
  topArtists: Array<{ name: string; count: number }>
  topLanguages: Array<{ language: string; count: number }>
}

export function computeListeningStats(
  recent: RecentSong[],
  favorites: LibrarySong[],
): ListeningStats {
  const artistCounts = new Map<string, number>()
  const langCounts = new Map<string, number>()
  let totalSeconds = 0

  for (const song of recent) {
    totalSeconds += song.duration && song.duration > 0 ? song.duration : 180
    const artists = (song.artists || '').split(',').map((a) => a.trim()).filter(Boolean)
    for (const artist of artists) {
      artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1)
    }
    const lang = (song.language || 'Unknown').trim()
    langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1)
  }

  const topArtists = [...artistCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }))

  const topLanguages = [...langCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([language, count]) => ({ language, count }))

  return {
    totalPlays: recent.length,
    estimatedMinutes: Math.round(totalSeconds / 60),
    favoritesCount: favorites.length,
    topArtists,
    topLanguages,
  }
}
