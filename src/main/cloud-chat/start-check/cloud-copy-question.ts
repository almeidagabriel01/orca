import { stripVTControlCharacters } from 'node:util'

/** Set by the host on every start: `1` when the owner allowed the copy, removed otherwise. */
export const CLOUD_COPY_ALLOWED_ENV = 'ORCA_CLOUD_COPY_ALLOWED'
/** How long to wait between the two keys, or the CLI reads them as one. */
export const CLOUD_COPY_KEY_PAUSE_MS = 500

// Keyboard-mode switches, which stripVTControlCharacters leaves half of behind.
// eslint-disable-next-line no-control-regex
const KEYBOARD_MODE = /\u001b\[[<>=][\d;]*[a-z]/g

// Claude Code's upload question as measured, without spaces: the CLI draws it word by word. The
// cursor must be on "No", and the folder's path is the only part that differs.
const BEFORE_FOLDER = 'UploadthisrepositorytoAnthropic?'
const AFTER_FOLDER = [
  "Thiscloudsessionisn'tstartingfromGitHub,soClaudeCodewoulduploadyourlocalrepositoryinstead,includingunpushedcommitsanduncommittedchangestotrackedfiles.",
  "❯No,don'tstartthesession",
  "Yes,uploaditanddon'taskagainforthisrepository",
  'entertoconfirm·esctocancel'
].join('')

/** The keys that answer "Yes", or null unless the owner allowed the copy and `output` shows exactly
 *  that question for `folder`. Answer it once: the screen stays in the output afterwards. */
export function cloudCopyQuestionKeys(
  output: string,
  allowed: boolean,
  folder: string
): string[] | null {
  if (!allowed) {
    return null
  }
  const squeeze = (text: string): string => text.replace(/\s+/g, '')
  const screen = squeeze(stripVTControlCharacters(output.replace(KEYBOARD_MODE, '')))
  const asked = screen.includes(BEFORE_FOLDER + squeeze(folder) + AFTER_FOLDER)
  // Down to "Yes", then Enter.
  return asked ? ['\u001b[B', '\r'] : null
}
