import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mergePlaylistSongs, reassignGuestQueueItems, type SyncQueueItem } from '../src/storage/syncMeta.ts'
import type { LibrarySong } from '../src/storage/library.ts'

function makeSong(id: string, name = id): LibrarySong {
  return {
    id,
    name,
    language: 'Tamil',
    duration: 200,
    albumName: 'Album',
    albumId: 'alb1',
    artists: 'Artist',
    artwork: '',
  }
}

describe('syncMeta helpers', () => {
  it('reassigns guest queue items to authenticated user and isolates other users', () => {
    const items: SyncQueueItem[] = [
      { id: '1', userId: 'guest', entity: 'favorite', action: 'delete', entityId: 's1', createdAt: 10 },
      { id: '2', userId: 'other-user', entity: 'favorite', action: 'upsert', entityId: 's2', createdAt: 20 },
      { id: '3', userId: 'user-a', entity: 'playlist', action: 'upsert', entityId: 'p1', createdAt: 30 },
    ]
    const migrated = reassignGuestQueueItems(items, 'user-a')
    assert.equal(migrated.length, 2)
    assert.deepEqual(migrated.map((i) => i.id), ['1', '3'])
    assert.equal(migrated[0]?.userId, 'user-a')
  })

  it('merges playlist songs without duplicates while preserving cloud-first order', () => {
    const cloud = [makeSong('s1'), makeSong('s2')]
    const local = [makeSong('s2'), makeSong('s3')]
    const merged = mergePlaylistSongs(local, cloud)
    assert.deepEqual(merged.map((s) => s.id), ['s1', 's2', 's3'])
  })
})
