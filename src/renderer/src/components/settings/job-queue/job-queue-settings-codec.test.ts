import { describe, expect, it } from 'vitest'
import { invalidPatterns, linesToList, pairsToText, parsePairs } from './job-queue-settings-codec'

describe('job-queue-settings-codec', () => {
  it('splits and trims lines', () => {
    expect(linesToList(' a \n\n b ')).toEqual(['a', 'b'])
  })
  it('flags invalid regex only', () => {
    expect(invalidPatterns(['^pnpm\\b', '(', 'a|b'])).toEqual(['('])
  })
  it('round-trips pairs and drops malformed lines', () => {
    expect(parsePairs('pnpm=180\nbad\n=3\nx=')).toEqual([['pnpm', '180']])
    expect(parsePairs(pairsToText([['a', 1]]))).toEqual([['a', '1']])
  })
})
