import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const CLOUD_READ_COMMAND = 'orca-cloud-read'
/** Starts the command's answer, whatever Claude Code writes before it. */
export const CLOUD_READ_ANSWER = 'ORCA-CLOUD-READ '

// Claude Code runs a mod's command itself, so a read calls the tool without any model. The files are
// written from here rather than shipped beside the app, so a packaged app can't miss them.
const MOD_FILES: Record<string, string> = {
  '.claude-plugin/plugin.json': JSON.stringify({
    name: CLOUD_READ_COMMAND,
    version: '1.0.0',
    description: 'Reads a Claude cloud session for Orca'
  }),
  'hooks/hooks.json': JSON.stringify({ modules: ['./register.js'] }),
  'hooks/register.js': `export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: '${CLOUD_READ_COMMAND}', description: 'Reads one page of a cloud session' })
    return next(e)
  })
  on('command.run', { command: '${CLOUD_READ_COMMAND}' }, async ($, e) => {
    let answer
    try {
      answer = await $.mcp.call('claude-code-remote', 'list_events', JSON.parse(e.args))
    } catch (error) {
      answer = { isError: true, content: [{ type: 'text', text: String(error?.message ?? error) }] }
    }
    return { text: '${CLOUD_READ_ANSWER}' + JSON.stringify(answer) }
  })
}
`
}

const written = new Map<string, Promise<string>>()

async function write(pluginDir: string): Promise<string> {
  for (const [name, content] of Object.entries(MOD_FILES)) {
    const path = join(pluginDir, name)
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    // Other chats' bridges write the same files; a rename never shows one half written.
    const next = `${path}.${process.pid}.tmp`
    await writeFile(next, content, { mode: 0o600 })
    await rename(next, path)
  }
  return pluginDir
}

/** The mod's folder under `directory`, written once per process. */
export function claudeCloudReadMod(directory: string): Promise<string> {
  const pluginDir = join(directory, 'read-mod')
  let done = written.get(pluginDir)
  if (!done) {
    done = write(pluginDir)
    written.set(pluginDir, done)
    done.catch(() => written.delete(pluginDir))
  }
  return done
}
