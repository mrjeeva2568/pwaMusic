import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  appendQueueItem,
  canAdvance,
  canRetreat,
  planNext,
  planPrevious,
  previousShouldRestart,
  remapIndexes,
  type TransportSnapshot,
} from '../src/player/transport.ts'

function snapshot(overrides: Partial<TransportSnapshot> = {}): TransportSnapshot {
  return {
    queueLength: 3,
    currentIndex: 0,
    shuffle: false,
    repeat: 'off',
    shufflePlayed: [],
    history: [],
    ...overrides,
  }
}

describe('planNext', () => {
  it('advances through a linear queue and wraps around', () => {
    const middle = planNext(snapshot({ currentIndex: 1 }))
    assert.deepEqual(middle, { type: 'goto', index: 2, shufflePlayed: [], history: [1] })
    const end = planNext(snapshot({ currentIndex: 2 }))
    assert.deepEqual(end, { type: 'goto', index: 0, shufflePlayed: [], history: [2] })
    assert.equal(canAdvance(snapshot({ currentIndex: 2 })), true)
  })

  it('wraps repeat all across multiple songs and replays a one-song queue', () => {
    assert.equal(planNext(snapshot({ currentIndex: 2, repeat: 'all' })).type, 'goto')
    assert.equal((planNext(snapshot({ currentIndex: 2, repeat: 'all' })) as { index: number }).index, 0)
    assert.equal(planNext(snapshot({ queueLength: 1, currentIndex: 0, repeat: 'all' })).type, 'restart')
    assert.equal(canAdvance(snapshot({ queueLength: 1, currentIndex: 0, repeat: 'all' })), true)
  })

  it('plays each shuffled song once, then stops or starts another pass', () => {
    const first = planNext(snapshot({ shuffle: true, shufflePlayed: [0] }), () => 0)
    assert.equal(first.type, 'goto')
    if (first.type !== 'goto') return
    assert.equal(first.index, 1)
    assert.deepEqual(first.history, [0])

    const second = planNext(snapshot({ shuffle: true, currentIndex: 1, shufflePlayed: first.shufflePlayed, history: first.history }), () => 0)
    assert.equal(second.type, 'goto')
    if (second.type !== 'goto') return
    assert.equal(second.index, 2)

    const done = planNext(snapshot({ shuffle: true, currentIndex: 2, shufflePlayed: second.shufflePlayed, history: second.history }), () => 0)
    assert.equal(done.type, 'none')

    const wrapped = planNext(snapshot({ shuffle: true, repeat: 'all', currentIndex: 2, shufflePlayed: second.shufflePlayed }), () => 0)
    assert.equal(wrapped.type, 'goto')
    if (wrapped.type !== 'goto') return
    assert.equal(wrapped.index, 0)
    assert.deepEqual(wrapped.shufflePlayed, [2, 0])
  })

  it('replays the only shuffled song when repeat all is on', () => {
    assert.equal(planNext(snapshot({ queueLength: 1, currentIndex: 0, shuffle: true, repeat: 'all', shufflePlayed: [0] })).type, 'restart')
  })

  it('rejects an index outside the queue', () => {
    assert.equal(planNext(snapshot({ currentIndex: 4 })).type, 'none')
    assert.equal(planNext(snapshot({ currentIndex: null })).type, 'none')
  })
})

describe('planPrevious', () => {
  it('restarts after 3 seconds and steps back before that', () => {
    assert.equal(previousShouldRestart(3), false)
    assert.equal(previousShouldRestart(3.01), true)
    const step = planPrevious(snapshot({ currentIndex: 1 }))
    assert.equal(step.type, 'goto')
    if (step.type !== 'goto') return
    assert.equal(step.index, 0)
  })

  it('wraps to the end for repeat all and replays a single song', () => {
    const wrapped = planPrevious(snapshot({ currentIndex: 0, repeat: 'all' }))
    assert.equal(wrapped.type, 'goto')
    if (wrapped.type !== 'goto') return
    assert.equal(wrapped.index, 2)
    assert.equal(planPrevious(snapshot({ queueLength: 1, currentIndex: 0, repeat: 'all' })).type, 'restart')
    assert.equal(canRetreat(snapshot({ currentIndex: 0, repeat: 'off' })), false)
  })

  it('uses shuffle history instead of linear order', () => {
    const step = planPrevious(snapshot({ shuffle: true, currentIndex: 2, shufflePlayed: [0, 1, 2], history: [0, 1] }))
    assert.deepEqual(step, { type: 'goto', index: 1, shufflePlayed: [0, 1], history: [0] })
  })
})

describe('queue edits', () => {
  it('remaps indexes when a row before the pointer is removed', () => {
    assert.deepEqual(remapIndexes([0, 2, 3], 1), [0, 1, 2])
    assert.deepEqual(remapIndexes([1], 1), [])
  })

  it('does not append the same song twice in a row', () => {
    const song = { id: 'a' }
    assert.deepEqual(appendQueueItem([song], song), [song])
    assert.deepEqual(appendQueueItem([{ id: 'a' }], { id: 'b' }), [{ id: 'a' }, { id: 'b' }])
    assert.deepEqual(appendQueueItem([{ id: 'a' }], { id: '' }), [{ id: 'a' }])
  })
})
