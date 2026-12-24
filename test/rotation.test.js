import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { clampIntervalSeconds, pickNext, validRotationIds } from '../lib/rotation.js'

describe('validRotationIds', () => {
  it('keeps known ids in order without duplicates', () => {
    const known = new Map([['1', {}], ['2', {}], ['3', {}]])
    assert.deepEqual(validRotationIds(['2', '1', '2', '9', 4, null], known), ['2', '1'])
    assert.deepEqual(validRotationIds(['1', '2'], ['1', '2']), ['1', '2'])
    assert.deepEqual(validRotationIds(undefined, known), [])
    assert.deepEqual(validRotationIds(['1'], null), [])
  })
})

describe('clampIntervalSeconds', () => {
  it('clamps to the supported range and rejects junk', () => {
    assert.equal(clampIntervalSeconds(1), 30)
    assert.equal(clampIntervalSeconds(1800), 1800)
    assert.equal(clampIntervalSeconds(10 ** 9), 86_400)
    assert.equal(clampIntervalSeconds('60'), 1800)
    assert.equal(clampIntervalSeconds(Number.NaN), 1800)
    assert.equal(clampIntervalSeconds(90.6), 91)
  })
})

describe('pickNext', () => {
  it('returns null for an empty list', () => {
    assert.equal(pickNext({ ids: [], order: 'random', cursor: 0, currentId: null }), null)
    assert.equal(pickNext({ ids: null, order: 'random', cursor: 0, currentId: null }), null)
  })

  it('never repeats the current wallpaper in random order', () => {
    const ids = ['a', 'b', 'c']
    for (let i = 0; i < 200; i++) {
      const pick = pickNext({ ids, order: 'random', cursor: 0, currentId: 'b', random: () => (i % 10) / 10 })
      assert.notEqual(pick.id, 'b')
      assert.ok(ids.includes(pick.id))
      assert.ok(Number.isInteger(pick.cursor) && pick.cursor >= 0 && pick.cursor < ids.length)
    }
  })

  it('walks the list in sequential order and wraps around', () => {
    const ids = ['a', 'b', 'c']
    assert.deepEqual(pickNext({ ids, order: 'sequential', cursor: 0, currentId: 'a' }), { id: 'b', cursor: 2 })
    assert.deepEqual(pickNext({ ids, order: 'sequential', cursor: 2, currentId: 'c' }), { id: 'a', cursor: 1 })
    assert.deepEqual(pickNext({ ids, order: 'sequential', cursor: 2, currentId: 'zzz' }), { id: 'c', cursor: 0 })
    assert.deepEqual(pickNext({ ids, order: 'sequential', cursor: -5, currentId: null }), { id: 'a', cursor: 1 })
  })

  it('handles a single wallpaper', () => {
    assert.deepEqual(pickNext({ ids: ['only'], order: 'random', cursor: 0, currentId: 'only' }), { id: 'only', cursor: 0 })
    assert.deepEqual(pickNext({ ids: ['only'], order: 'sequential', cursor: 0, currentId: 'only' }), { id: 'only', cursor: 0 })
  })

  it('covers every other wallpaper when the first roll hits the current one', () => {
    const ids = ['a', 'b', 'c']
    const seen = new Set()
    for (let i = 0; i < 50; i++) {
      seen.add(pickNext({ ids, order: 'random', cursor: 0, currentId: 'a', random: () => 0 }).id)
      seen.add(pickNext({ ids, order: 'random', cursor: 0, currentId: 'a', random: () => 0.5 }).id)
      seen.add(pickNext({ ids, order: 'random', cursor: 0, currentId: 'a', random: () => 0.999 }).id)
    }
    assert.deepEqual([...seen].sort(), ['b', 'c'])
  })
})
