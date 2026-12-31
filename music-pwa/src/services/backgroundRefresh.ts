import { pingHealth } from './jiosaavn'

const STALE_MS = 5 * 60 * 1000
let lastRefreshAt = 0
let inFlight: Promise<void> | null = null

/**
 * Single-flight background refresh for Web/PWA.
 * Deduplicates concurrent calls, respects browser tab suspension,
 * and triggers on visibilitychange / focus / online events.
 */
export function triggerBackgroundRefresh(force = false): Promise<void> {
  const now = Date.now()
  if (!force && now - lastRefreshAt < STALE_MS) {
    return Promise.resolve()
  }
  if (inFlight) return inFlight

  inFlight = (async () => {
    try {
      await pingHealth()
      lastRefreshAt = Date.now()
    } finally {
      inFlight = null
    }
  })()

  return inFlight
}

export function startBackgroundRefreshListeners(onResume?: () => void): () => void {
  const handleResume = () => {
    if (document.visibilityState === 'visible') {
      void triggerBackgroundRefresh().then(() => onResume?.())
    }
  }
  const handleOnline = () => {
    void triggerBackgroundRefresh(true).then(() => onResume?.())
  }

  document.addEventListener('visibilitychange', handleResume)
  window.addEventListener('focus', handleResume)
  window.addEventListener('online', handleOnline)

  return () => {
    document.removeEventListener('visibilitychange', handleResume)
    window.removeEventListener('focus', handleResume)
    window.removeEventListener('online', handleOnline)
  }
}
