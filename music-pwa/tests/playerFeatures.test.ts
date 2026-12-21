import assert from 'node:assert/strict'
import test from 'node:test'
import { clampCrossfadeSeconds, computeCrossfadeGains, formatSleepRemaining } from '../src/player/audioFeatures.ts'
import { reorderQueue } from '../src/player/queueReorder.ts'

test('clampCrossfadeSeconds bounds between 0 and 12', () => {
  assert.equal(clampCrossfadeSeconds(-5), 0)
  assert.equal(clampCrossfadeSeconds(4.6), 5)
  assert.equal(clampCrossfadeSeconds(20), 12)
})

test('computeCrossfadeGains uses equal-power curve', () => {
  const start = computeCrossfadeGains(0)
  assert.equal(start.outgoing, 1)
  assert.equal(start.incoming, 0)
  const end = computeCrossfadeGains(1)
  assert.ok(end.outgoing < 1e-6)
  assert.equal(end.incoming, 1)
})

test('formatSleepRemaining formats mm:ss or Off', () => {
  assert.equal(formatSleepRemaining(0), 'Off')
  assert.equal(formatSleepRemaining(65_000), '1:05')
})

test('reorderQueue updates items and currentIndex', () => {
  const res = reorderQueue(['a', 'b', 'c', 'd'], 3, 1, 1)
  assert.deepEqual(res.items, ['a', 'd', 'b', 'c'])
  assert.equal(res.currentIndex, 2)
})
