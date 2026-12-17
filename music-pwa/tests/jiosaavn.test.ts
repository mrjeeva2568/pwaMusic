import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getArtistNames, getArtwork, getPlaybackUrl, isSafeMediaUrl, type SaavnSong } from '../src/services/jiosaavn.ts'

describe('jiosaavn helpers', () => {
  it('validates safe media URLs', () => {
    assert.equal(isSafeMediaUrl('https://aac.saavncdn.com/123.mp4'), true)
    assert.equal(isSafeMediaUrl('http://127.0.0.1:3000/stream.mp3'), true)
    assert.equal(isSafeMediaUrl('javascript:alert(1)'), false)
    assert.equal(isSafeMediaUrl('data:text/html,<script>'), false)
    assert.equal(isSafeMediaUrl(undefined), false)
  })

  it('selects preferred playback quality with fallback', () => {
    const song: SaavnSong = {
      id: '1',
      name: 'Test',
      downloadUrl: [
        { quality: '96kbps', url: 'https://cdn.example.com/96.mp4' },
        { quality: '160kbps', url: 'https://cdn.example.com/160.mp4' },
      ],
    }
    assert.equal(getPlaybackUrl(song, '320kbps')?.quality, '160kbps')
    assert.equal(getPlaybackUrl(song, '96kbps')?.quality, '96kbps')
  })

  it('extracts unique artist names and artwork', () => {
    const song: SaavnSong = {
      id: '2',
      name: 'Song',
      artists: { primary: [{ name: 'Artist A' }, { name: 'Artist A' }, { name: 'Artist B' }] },
      image: [
        { quality: '150x150', url: 'https://cdn.example.com/150.jpg' },
        { quality: '500x500', url: 'https://cdn.example.com/500.jpg' },
      ],
    }
    assert.equal(getArtistNames(song), 'Artist A, Artist B')
    assert.equal(getArtwork(song, '500x500'), 'https://cdn.example.com/500.jpg')
  })
})
