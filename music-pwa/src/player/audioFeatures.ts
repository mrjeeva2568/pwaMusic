export const SLEEP_PRESETS_MINUTES = [0, 15, 30, 45, 60] as const
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const

export function clampCrossfadeSeconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0
  return Math.min(12, Math.round(seconds))
}

export function computeCrossfadeGains(progress: number): { outgoing: number; incoming: number } {
  const t = Math.max(0, Math.min(1, progress))
  // Equal-power crossfade curve
  return {
    outgoing: Math.cos(t * Math.PI * 0.5),
    incoming: Math.sin(t * Math.PI * 0.5),
  }
}

export function formatSleepRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 'Off'
  const totalSec = Math.ceil(remainingMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}
