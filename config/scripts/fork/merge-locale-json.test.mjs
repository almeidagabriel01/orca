import { describe, expect, it } from 'vitest'
import { mergeLocaleJson } from './merge-locale-json.mjs'

const merge = (base, ours, theirs) =>
  JSON.parse(mergeLocaleJson(...[base, ours, theirs].map((v) => JSON.stringify(v))))

describe('locale JSON 3-way merge', () => {
  it('unions keys, takes upstream on a key both sides changed, keeps a side-only edit', () => {
    const base = { a: { x: '1', y: '2' }, b: 'b' }
    const ours = { a: { x: 'fork', y: '2', forkKey: 'f' }, b: 'fork-b', c: 'fork-c' }
    const theirs = { a: { x: 'up', y: 'up-y', upKey: 'u' }, b: 'b' }
    expect(merge(base, ours, theirs)).toEqual({
      a: { x: 'up', y: 'up-y', upKey: 'u', forkKey: 'f' },
      b: 'fork-b',
      c: 'fork-c'
    })
  })

  it('never lets a deletion drop a key the other side still has', () => {
    const base = { a: '1', b: '2' }
    expect(merge(base, { b: '2' }, { a: '1' })).toEqual({ a: '1', b: '2' })
  })

  it('orders keys like upstream and puts fork-only keys after their neighbour', () => {
    const merged = merge({}, { a: '1', f: 'f', b: '2' }, { a: '1', u: 'u', b: '2' })
    expect(Object.keys(merged)).toEqual(['a', 'f', 'u', 'b'])
  })
})
