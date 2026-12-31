import assert from 'node:assert/strict'
import test from 'node:test'
import { clearApiCaches, getSongDetails, JioSaavnError } from '../src/services/jiosaavn.ts'
import {
  clearPlaybackSession,
  loadPlaybackSession,
  savePlaybackSession,
  sessionKey,
  stripStreamUrls,
  type PlaybackSession,
} from '../src/storage/sessionStore.ts'

function createMockSettingsDb() {
  const store = new Map<string, { key: string; value: PlaybackSession }>()
  return {
    store,
    async put(_storeName: 'settings', record: { key: string; value: PlaybackSession }) {
      store.set(record.key, record)
    },
    async get(_storeName: 'settings', key: string) {
      return store.get(key)
    },
    async delete(_storeName: 'settings', key: string) {
      store.delete(key)
    },
  }
}

test('sessionStore saves { key, value } in settings, strips downloadUrl, restores, and clears', async () => {
  const db = createMockSettingsDb()
  await savePlaybackSession(
    'user-42',
    {
      queue: [
        {
          id: 'song-1',
          name: 'Track One',
          language: 'tamil',
          downloadUrl: [{ quality: '320kbps', url: 'https://cdn.example/1.mp4' }],
        },
      ],
      currentIndex: 0,
      position: 47,
      shuffle: true,
      repeat: 'all',
      history: [0],
      shufflePlayed: [0],
    },
    db,
  )

  const raw = db.store.get(sessionKey('user-42'))
  assert.ok(raw)
  assert.equal(raw.key, 'playback_session_user-42')
  assert.equal(raw.value.queue[0].downloadUrl, undefined)

  const restored = await loadPlaybackSession('user-42', db)
  assert.ok(restored)
  assert.equal(restored.position, 47)
  assert.equal(restored.shuffle, true)
  assert.equal(restored.repeat, 'all')

  await clearPlaybackSession('user-42', db)
  assert.equal(await loadPlaybackSession('user-42', db), null)
})

test('stripStreamUrls removes downloadUrl from queued songs', () => {
  const stripped = stripStreamUrls([
    {
      id: '1',
      name: 'Song A',
      language: 'tamil',
      downloadUrl: [{ quality: '320kbps', url: 'https://example.com/a.mp4' }],
    },
  ])
  assert.equal(stripped[0].downloadUrl, undefined)
  assert.equal(stripped[0].id, '1')
})

test('getSongDetails retries 502, bypasses cache fallback when bypassCache=true, and does not retry 404', async () => {
  clearApiCaches()
  const originalFetch = globalThis.fetch
  let calls = 0
  try {
    globalThis.fetch = (async () => {
      calls += 1
      if (calls === 1) {
        return new Response('Bad Gateway', { status: 502 })
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: [{ id: 'abc', name: 'Recovered Song', language: 'hindi' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const first = await getSongDetails('abc')
    assert.equal(first.name, 'Recovered Song')
    assert.equal(calls, 2)

    // Subsequent normal call must hit fetch again (no early cache return)
    const second = await getSongDetails('abc')
    assert.equal(second.name, 'Recovered Song')
    assert.equal(calls, 3)

    // bypassCache=true must hit fetch and reject if it fails (no cache fallback)
    globalThis.fetch = (async () => new Response('Server Error', { status: 500 })) as typeof fetch
    await assert.rejects(() => getSongDetails('abc', undefined, true), JioSaavnError)

    // 404 must not retry
    let notFoundCalls = 0
    globalThis.fetch = (async () => {
      notFoundCalls += 1
      return new Response(JSON.stringify({ success: false, message: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch
    await assert.rejects(() => getSongDetails('missing'), JioSaavnError)
    assert.equal(notFoundCalls, 1)
  } finally {
    globalThis.fetch = originalFetch
    clearApiCaches()
  }
})
