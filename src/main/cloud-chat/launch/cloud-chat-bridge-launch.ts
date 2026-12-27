import type {
  AgentSessionExecutionLocation,
  AgentSessionRecord
} from '#shared/agent-session/lifecycle/agent-session-record'
import type { CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import { isNativeLocalLocation } from '#shared/execution-host/execution-host'
import { isBunStandaloneRuntime } from '#shared/runtime/bun-compiled-executable'
import type { AcpStructuredLaunch } from '../../acp/launch/acp-structured-launch-resolution'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { ensureNodePtySpawnHelperExecutableAsync } from '../../pty/rust-pty-host/node-pty-fallback'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import { cloudRunAccountProblem } from '../start-check/cloud-run-account-problem'
import { cloudStartWords } from '../start-check/cloud-start-error'
import { cloudChatBridgeArgs } from '../bridge/cloud-chat-bridge-args'
import { cloudChatThreadsDirectory } from '../bridge/cloud-chat-thread'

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
    launch: Pick<AcpStructuredLaunch, 'command' | 'prefixArgs' | 'args'>
  }
>(
  part: (...request: Request) => Promise<Part>,
  agent: CloudChatAgent,
  stateDirectory: string
): (...request: Request) => Promise<Part> {
  return async (...request) => {
    const resolved = await part(...request)
    const { command, prefixArgs } = resolved.launch
    // Only Claude's runs are bound to a login; Orca starts no other cloud yet.
    const accountKey =
      agent === 'claude-cloud' ? (request[0].record.cloudRun?.accountKey ?? '') : null
    const problem =
      accountKey !== null &&
      (await cloudRunAccountProblem(resolved.env.CLAUDE_CONFIG_DIR, accountKey))
    if (problem) {
      throw new AgentSessionPreSpawnError(problem, { message: cloudStartWords(problem) })
    }
    await READY_HOST[agent]?.()
    return {
      ...resolved,
      // The bridge asks the same again before each send and read.
      env: {
        ...resolved.env,
        ...(accountKey === null ? {} : { ORCA_CLOUD_ACCOUNT_KEY: accountKey })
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
            command,
            prefixArgs
          })
        ]
      }
    }
  }
}
