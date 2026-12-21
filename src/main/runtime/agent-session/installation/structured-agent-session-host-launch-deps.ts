import type { StructuredAgentSessionRuntimeDeps } from './structured-agent-session-runtime-contract'

/** The launch account, tools and worker-settlement deps the host takes as given. */
export function hostLaunchDeps(deps: StructuredAgentSessionRuntimeDeps) {
  return {
    workerDispatchesSettled: deps.workerDispatchesSettled,
    ...(deps.launchAccountHome ? { launchAccountHome: deps.launchAccountHome } : {}),
    ...(deps.launchAccountChoice ? { launchAccountChoice: deps.launchAccountChoice } : {}),
    ...(deps.launchTools ? { launchTools: deps.launchTools } : {})
  }
}
