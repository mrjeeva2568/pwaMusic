import assert from 'node:assert/strict'
import test from 'node:test'
import { stripStreamUrls } from '../src/storage/sessionStore.ts'

test('stripStreamUrls removes downloadUrl from queued songs', () => {
  const songs = [
    {
      id: '1',
      name: 'Song A',
      language: 'tamil',
      downloadUrl: [{ quality: '320kbps', url: 'https://example.com/a.mp4' }],
    },
  ]
  const stripped = stripStreamUrls(songs)
  assert.deepEqual(stripped[0].downloadUrl, [])
  assert.equal(stripped[0].id, '1')
})
