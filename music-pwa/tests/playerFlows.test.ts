import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BASE_RECOVERY_DELAY_MS,
  MAX_RECOVERY_ATTEMPTS,
  MAX_RECOVERY_DELAY_MS,
  StreamRecoveryController,
} from '../src/player/streamRecovery.ts'
import { clearApiCaches, getSongDetails, JioSaavnError, prefetchSongDetails } from '../src/services/jiosaavn.ts'
import {
  clearPlaybackSession,
  loadPlaybackSession,
  savePlaybackSession,
  saveQuickPosition,
  type PlaybackSession,
} from '../src/storage/sessionStore.ts'

function installMockLocalStorage() {
  const map = new Map<string, string>()
  const prev = (globalThis as { localStorage?: Storage }).localStorage
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)) },
    removeItem: (k: string) => { map.delete(k) },
    clear: () => { map.clear() },
  }
  return () => {
    ;(globalThis as { localStorage?: Storage }).localStorage = prev
  }
}

test('recovery keeps position, retry count, and intent when streamUrl is temporarily empty', () => {
  const c = new StreamRecoveryController()

  // Start playing song-1
  let res = c.syncStream({ songId: 'song-1', streamUrl: 'https://cdn/1-old.mp4', playToken: 1, initialSeek: null, audioCurrentTime: 0 })
  assert.equal(res.action, 'load')
  assert.equal(res.shouldPlay, true)
  assert.equal(c.userWantsPlayback, true)

  // Audio errors at 83.5s -> schedule recovery #1
  const sched1 = c.scheduleRecovery(83.5)
  assert.equal(sched1.scheduled, true)
  assert.equal(sched1.attempt, 1)
  assert.equal(sched1.delayMs, BASE_RECOVERY_DELAY_MS)
  assert.equal(c.pendingSeek, 83.5)

  // App sets streamUrl='' while fetching a fresh URL for song-1
  res = c.syncStream({ songId: 'song-1', streamUrl: '', playToken: 1, initialSeek: null, audioCurrentTime: 0 })
  assert.equal(res.action, 'preserve_pending')
  assert.equal(c.pendingSeek, 83.5)
  assert.equal(c.recoveryAttempts, 1)
  assert.equal(c.userWantsPlayback, true)
  assert.equal(c.lastSongId, 'song-1')

  // Fresh URL arrives (playToken unchanged because onRetry uses autoPlay=false)
  res = c.syncStream({ songId: 'song-1', streamUrl: 'https://cdn/1-fresh.mp4', playToken: 1, initialSeek: null, audioCurrentTime: 0 })
  assert.equal(res.action, 'load')
  assert.equal(res.seekTo, 83.5)
  assert.equal(res.shouldPlay, true)
  assert.equal(c.recoveryAttempts, 1)

  // Successful playback resets counters
  c.onPlaySuccess()
  assert.equal(c.recoveryAttempts, 0)
  assert.equal(c.awaitingRecovery, false)
})

test('resolve errors retry with capped backoff, resume on online, and show Retry only after limit', () => {
  const c = new StreamRecoveryController()
  c.syncStream({ songId: 'song-1', streamUrl: '', playToken: 1, initialSeek: null, audioCurrentTime: 0 })
  assert.equal(c.userWantsPlayback, true)

  const delays: number[] = []
  for (let i = 0; i < MAX_RECOVERY_ATTEMPTS; i++) {
    // Error should stay hidden while retries remain
    assert.equal(c.shouldShowResolveError('Network down', false), false)
    const s = c.scheduleRecovery(12)
    assert.equal(s.scheduled, true)
    assert.equal(s.exhausted, false)
    delays.push(s.delayMs)
    // Online event while awaiting recovery allows immediate retry
    assert.equal(c.shouldResumeOnOnline(), true)
  }

  assert.deepEqual(
    delays,
    [1500, 3000, 6000, 12000].map((d) => Math.min(MAX_RECOVERY_DELAY_MS, d)),
  )

  // Next failure exhausts retries -> show Retry
  const final = c.scheduleRecovery(12)
  assert.equal(final.scheduled, false)
  assert.equal(final.exhausted, true)
  assert.equal(c.shouldShowResolveError('Network down', false), true)
  assert.equal(c.shouldResumeOnOnline(), false)

  // "online" event resets exhausted recovery and retries automatically if user wants playback
  assert.equal(c.onOnline(), true)
  assert.equal(c.recoveryAttempts, 0)
  assert.equal(c.exhausted, false)
  assert.equal(c.awaitingRecovery, true)

  // "online" must NOT retry after user pauses
  c.onUserPause()
  assert.equal(c.onOnline(), false)

  // Restore intent for manual Retry check
  c.onUserPlay()
  c.exhausted = true
  // Manual Retry resets count, keeps intent true and position 12s
  c.onManualRetry()
  assert.equal(c.recoveryAttempts, 0)
  assert.equal(c.exhausted, false)
  assert.equal(c.pendingSeek, 12)
  assert.equal(c.userWantsPlayback, true)
})

test('buffered unexpected pause retries once only when tab becomes visible, never after user pause, and stays paused on reject', () => {
  const c = new StreamRecoveryController()
  c.syncStream({ songId: 'song-1', streamUrl: 'https://cdn/1.mp4', playToken: 1, initialSeek: null, audioCurrentTime: 0 })

  // Visible buffered pause does NOT arm visible resume
  assert.equal(c.onBufferedUnexpectedPause(false), false)
  assert.equal(c.consumeVisibleResume(), false)

  // Hidden buffered unexpected pause arms one visible resume
  assert.equal(c.onBufferedUnexpectedPause(true), true)
  assert.equal(c.consumeVisibleResume(), true)
  // Second visibility event must NOT retry again
  assert.equal(c.consumeVisibleResume(), false)
  // Cannot arm again until playback succeeds
  assert.equal(c.onBufferedUnexpectedPause(true), false)

  // If play() is rejected on that visible resume (even non-NotAllowedError), stay paused
  c.onPlayRejected(false, true)
  assert.equal(c.userWantsPlayback, false)
  assert.equal(c.pendingVisibleResume, false)

  // After user/lock-screen pause, visible resume must never trigger
  c.onUserPlay()
  c.onPlaySuccess()
  assert.equal(c.onBufferedUnexpectedPause(true), true)
  c.onUserPause()
  assert.equal(c.consumeVisibleResume(), false)
})

test('NotAllowedError stops retries immediately and surfaces error; unexpected pause respects external pauses', () => {
  const c = new StreamRecoveryController()
  c.syncStream({ songId: 'song-1', streamUrl: 'https://cdn/1.mp4', playToken: 1, initialSeek: null, audioCurrentTime: 0 })

  // External pause with buffered media (headphone unplug / call / lock-screen) must NOT fight pause
  assert.equal(c.shouldRetryUnexpectedPause(4), false)

  // Low readyState unexpected pause retries only up to limit (2)
  assert.equal(c.shouldRetryUnexpectedPause(1), true)
  assert.equal(c.shouldRetryUnexpectedPause(1), true)
  assert.equal(c.shouldRetryUnexpectedPause(1), false)

  // NotAllowedError kills playback intent and retries immediately
  c.onPlayRejected(true)
  assert.equal(c.userWantsPlayback, false)
  assert.equal(c.scheduleRecovery().scheduled, false)
  assert.equal(c.shouldShowResolveError('Autoplay blocked', false), true)
})

test('initialSeek applies only once and only to the restored song', () => {
  const c = new StreamRecoveryController()
  const initial = { songId: 'restored-song', position: 47 }

  // First load of restored song stays paused (playToken=0) and seeks to 47s
  let res = c.syncStream({ songId: 'restored-song', streamUrl: 'https://cdn/r.mp4', playToken: 0, initialSeek: initial, audioCurrentTime: 0 })
  assert.equal(res.seekTo, 47)
  assert.equal(res.shouldPlay, false)
  assert.equal(res.consumeInitialSeek, true)
  c.clearPendingSeek()

  // Switching to a different song must NOT apply restored song's initialSeek
  res = c.syncStream({ songId: 'other-song', streamUrl: 'https://cdn/o.mp4', playToken: 2, initialSeek: initial, audioCurrentTime: 0 })
  assert.equal(res.seekTo, null)
  assert.equal(res.consumeInitialSeek, false)
  assert.equal(res.shouldPlay, true)

  // Returning to restored song later must NOT reapply initialSeek
  res = c.syncStream({ songId: 'restored-song', streamUrl: 'https://cdn/r2.mp4', playToken: 3, initialSeek: initial, audioCurrentTime: 0 })
  assert.equal(res.seekTo, null)
  assert.equal(res.consumeInitialSeek, false)
})

test('fullReset clears active state for sign-out or user change', () => {
  const c = new StreamRecoveryController()
  c.syncStream({ songId: 'song-a', streamUrl: 'https://cdn/a.mp4', playToken: 1, initialSeek: null, audioCurrentTime: 0 })
  c.scheduleRecovery(65)
  c.fullReset()
  assert.equal(c.lastSongId, null)
  assert.equal(c.pendingSeek, null)
  assert.equal(c.userWantsPlayback, false)
  assert.equal(c.recoveryAttempts, 0)
  assert.equal(c.awaitingRecovery, false)
  assert.equal(c.exhausted, false)
})

test('sessionStore restores the most recently saved position, not the maximum, and checks songId', async () => {
  const restoreStorage = installMockLocalStorage()
  const store = new Map<string, { key: string; value: PlaybackSession }>()
  const db = {
    async put(_s: 'settings', rec: { key: string; value: PlaybackSession }) { store.set(rec.key, rec) },
    async get(_s: 'settings', k: string) { return store.get(k) },
    async delete(_s: 'settings', k: string) { store.delete(k) },
  }

  try {
    // Saved in IDB at t=1000 with position 120s
    await savePlaybackSession(
      'u1',
      {
        queue: [{ id: 's1', name: 'One', language: 'tamil' }],
        currentIndex: 0,
        position: 120,
        shuffle: false,
        repeat: 'off',
        history: [],
        shufflePlayed: [],
      },
      db,
      1000,
    )

    // User seeked backwards to 15s at t=2000 (saved in localStorage before abrupt close)
    saveQuickPosition('u1', 15, 's1', 2000)
    let loaded = await loadPlaybackSession('u1', db)
    assert.equal(loaded?.position, 15)

    // Stale localStorage from t=500 must NOT override newer IDB position (120s)
    saveQuickPosition('u1', 999, 's1', 500)
    loaded = await loadPlaybackSession('u1', db)
    assert.equal(loaded?.position, 120)

    // Quick position for a DIFFERENT song must be ignored
    saveQuickPosition('u1', 42, 's-other', 5000)
    loaded = await loadPlaybackSession('u1', db)
    assert.equal(loaded?.position, 120)

    await clearPlaybackSession('u1', db)
    assert.equal(await loadPlaybackSession('u1', db), null)
  } finally {
    restoreStorage()
  }
})

test('jiosaavn does not return early from responseCache, uses cache only on failure, and prefetch cache is one-time & expiring', async () => {
  clearApiCaches()
  const originalFetch = globalThis.fetch
  let calls = 0
  try {
    // 1. Two normal calls must both hit fetch (no early cache return)
    globalThis.fetch = (async () => {
      calls += 1
      return new Response(
        JSON.stringify({
          success: true,
          data: [{ id: 'live', name: `Version ${calls}`, language: 'hindi' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const v1 = await getSongDetails('live')
    const v2 = await getSongDetails('live')
    assert.equal(v1.name, 'Version 1')
    assert.equal(v2.name, 'Version 2')
    assert.equal(calls, 2)

    // 2. Fallback to responseCache after a failed request (500 non-retryable in retry set)
    globalThis.fetch = (async () => new Response('Server Error', { status: 500 })) as typeof fetch
    const fallback = await getSongDetails('live')
    assert.equal(fallback.name, 'Version 2')

    // 3. bypassCache=true must NOT fall back to responseCache
    await assert.rejects(() => getSongDetails('live', undefined, true), JioSaavnError)

    // 4. Prefetch cache is one-time and expires
    let pfCalls = 0
    globalThis.fetch = (async () => {
      pfCalls += 1
      return new Response(
        JSON.stringify({
          success: true,
          data: [{ id: 'next-track', name: `PF ${pfCalls}`, language: 'tamil' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    await prefetchSongDetails('next-track', undefined, 10_000)
    assert.equal(pfCalls, 1)

    // First read consumes prefetch entry (no fetch)
    const p1 = await getSongDetails('next-track')
    assert.equal(p1.name, 'PF 1')
    assert.equal(pfCalls, 1)

    // Second read hits fetch (one-time)
    const p2 = await getSongDetails('next-track')
    assert.equal(p2.name, 'PF 2')
    assert.equal(pfCalls, 2)

    // Expired prefetch entry is discarded and hits fetch
    await prefetchSongDetails('next-track', undefined, -1)
    assert.equal(pfCalls, 3)
    const p3 = await getSongDetails('next-track')
    assert.equal(p3.name, 'PF 4')
    assert.equal(pfCalls, 4)
  } finally {
    globalThis.fetch = originalFetch
    clearApiCaches()
  }
})
