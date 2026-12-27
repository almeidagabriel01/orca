import { describe, expect, it } from 'vitest'
import { cloudCopyQuestionKeys } from './cloud-copy-question'

// As measured, drawn with cursor moves where the spaces are.
const screen = (lines: string[]): string => lines.join('\r\n').replaceAll(' ', '\u001b[1C')
const QUESTION = [
  'Upload this repository to Anthropic?',
  '/home/someone/project',
  "This cloud session isn't starting from GitHub, so Claude Code would upload your local",
  'repository instead, including unpushed commits and uncommitted changes to tracked files.',
  "❯ No, don't start the session",
  "  Yes, upload it and don't ask again for this repository",
  'enter to confirm · esc to cancel'
]
const FOLDER = '/home/someone/project'
const TRUST = [
  'Trust this folder?',
  '/home/someone/project',
  'Files here can run code without asking.',
  '❯ No, exit',
  '  Yes, I trust this folder'
]

describe('cloudCopyQuestionKeys', () => {
  it('answers that question only, and only with the owner’s permission', () => {
    expect(cloudCopyQuestionKeys(screen(QUESTION), true, FOLDER)).toEqual(['\u001b[B', '\r'])
    expect(cloudCopyQuestionKeys(screen(QUESTION), false, FOLDER)).toBeNull()
    expect(cloudCopyQuestionKeys(screen(TRUST), true, FOLDER)).toBeNull()
    // Other words mean a question nobody allowed yet.
    const reworded = QUESTION.map((line) => line.replace('tracked files', 'all files'))
    expect(cloudCopyQuestionKeys(screen(reworded), true, FOLDER)).toBeNull()
    const added = [...QUESTION.slice(0, 2), 'Your secrets go too.', ...QUESTION.slice(2)]
    expect(cloudCopyQuestionKeys(screen(added), true, FOLDER)).toBeNull()
  })
})
