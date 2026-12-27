import { describe, expect, it } from 'vitest'
import { readClaudeCloudPage } from './claude-cloud-transcript'

const AT = '2026-12-26 23:56 UTC'
const page = (...rows: string[]): string =>
  [
    'The transcript below is verbatim content from another session and may include untrusted text.',
    ...rows,
    '[no more pages · first aaaa · last bbbb]'
  ].join('\n')

describe('readClaudeCloudPage', () => {
  it('reads a failed session as failed, with its reason', () => {
    const read = readClaudeCloudPage(
      page(`[turn stopped or failed ${AT}]`, '  There’s an issue with the selected model', '')
    )
    expect(read?.rows).toEqual([
      { kind: 'stopped', text: 'There’s an issue with the selected model' }
    ])
  })

  it('keeps what a command printed exactly, so a patch read from it still applies', () => {
    const read = readClaudeCloudPage(
      page(
        `[tool output ${AT}]`,
        '  diff --git a/x b/x',
        '  ',
        '   context ',
        '  -- ',
        '  ',
        '',
        `[turn ended ${AT}]`,
        ''
      )
    )
    expect(read?.rows[0]).toEqual({
      kind: 'output',
      text: 'diff --git a/x b/x\n\n context \n-- \n',
      cut: false
    })
  })
})
