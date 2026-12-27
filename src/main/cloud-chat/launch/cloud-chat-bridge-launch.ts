import type {
  AgentSessionExecutionLocation,
  AgentSessionRecord
} from '#shared/agent-session/lifecycle/agent-session-record'
import type { CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import { isNativeLocalLocation } from '#shared/execution-host/execution-host'
import { isBunStandaloneRuntime } from '#shared/runtime/bun-compiled-executable'
import type { AcpStructuredLaunch } from '../../acp/launch/acp-structured-launch-resolution'
import { ensureNodePtySpawnHelperExecutableAsync } from '../../pty/rust-pty-host/node-pty-fallback'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import { cloudChatBridgeArgs } from '../bridge/cloud-chat-bridge-args'
import { cloudChatThreadsDirectory } from '../bridge/cloud-chat-thread'
import { CLOUD_COPY_ALLOWED_ENV } from '../start-check/cloud-copy-question'

/** The bridge runs under Orca's own Node. On Windows an ended Codex leaves its cloud turn running,
 *  so Stop could not stop it. */
export function hostRunsCloudChats(platform: NodeJS.Platform = process.platform): boolean {
  return platform !== 'win32' && !isBunStandaloneRuntime()
}

export function supportsCloudChatLocation(location: AgentSessionExecutionLocation): boolean {
  return hostRunsCloudChats() && isNativeLocalLocation(location)
}

/** Plain Node cannot read inside `app.asar`, so a packaged app keeps the bridge beside it. */
function bridgeEntryPath(): string {
  return resolveWorkerThreadEntryPath(
    currentWorkerEntryLayout(__dirname),
    'cloud-chat-bridge-entry.js'
  ).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked')
}

/** What the host readies before the bridge starts. */
const READY_HOST: Record<CloudChatAgent, (() => Promise<void>) | null> = {
  // The bridge starts Claude's cloud sessions in a terminal of its own.
  'claude-cloud': ensureNodePtySpawnHelperExecutableAsync,
  'codex-cloud': null
}

/** Starts Orca's bridge in place of the vendor's CLI, which has no chat server for its cloud. */
export function withCloudChatBridge<
  Request extends [{ record: Pick<AgentSessionRecord, 'cloudRun'> }, ...unknown[]],
  Part extends {
    env: Record<string, string>
    launch: Pick<AcpStructuredLaunch, 'command' | 'prefixArgs' | 'args' | 'intendedOptions'>
  }
>(
  part: (...request: Request) => Promise<Part>,
  agent: CloudChatAgent,
  stateDirectory: string
): (...request: Request) => Promise<Part> {
  return async (...request) => {
    const resolved = await part(...request)
    const { command, prefixArgs, intendedOptions } = resolved.launch
    const { cloudRun } = request[0].record
    await READY_HOST[agent]?.()
    return {
      ...resolved,
      // The bridge asks `cloudRunAccountProblem` before each send and read, and says why it won't.
      env: {
        ...resolved.env,
        ORCA_CLOUD_ACCOUNT_KEY: cloudRun?.accountKey ?? '',
        // A run is only saved as a copy after the owner's "yes", which each start checks again.
        [CLOUD_COPY_ALLOWED_ENV]: cloudRun?.source === 'copy' ? '1' : ''
      },
      launch: {
        ...resolved.launch,
        // Set through `env`: the process supervisor drops this variable from a chat's environment.
        command: '/usr/bin/env',
        prefixArgs: [],
        args: [
          'ELECTRON_RUN_AS_NODE=1',
          process.execPath,
          bridgeEntryPath(),
          ...cloudChatBridgeArgs.write({
            agent,
            stateDirectory: cloudChatThreadsDirectory(stateDirectory),
            chat: {
              model: intendedOptions?.model,
              effort: intendedOptions?.effort,
              ...(cloudRun ? { run: { source: cloudRun.source, commit: cloudRun.commit } } : {})
            },
            command,
            prefixArgs
          })
        ]
      }
    }
  }
}
