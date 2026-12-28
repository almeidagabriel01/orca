import { stubCloudWorkers } from '@/component-fixtures/cloud-workers-stub'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { NativeChatComposerActions } from '@/components/native-chat/composer/controls/NativeChatComposerActions'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { loadHostStructuredAgents } from '@/runtime/native-chat/agent-catalogs/host-structured-agents'
import { AGENT_SESSION_AGENTS_METHOD } from '#shared/agent-session/agent-discovery/agent-session-registered-agents'
import { AGENT_SESSION_CLOUD_WORKERS_RUNTIME_CAPABILITY } from '#shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY } from '#shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type { AgentSessionCloudWorkers } from '#shared/agent-session/lifecycle/records/agent-session-person-choices'
import { NativeChatRunLocationPicker } from './NativeChatRunLocationPicker'

function ComposerFrame({ agent }: { agent: string }): React.JSX.Element {
  return (
    <div className="native-chat-appearance flex min-h-[230px] flex-col justify-end bg-chat-pane p-4">
      <div className="flex min-h-11 items-center rounded-xl border border-chat-composer-border bg-chat-composer-surface px-2.5 py-2 shadow-xs">
        <NativeChatRunLocationPicker
          harnessSwitch={{
            activeAgent: agent,
            pendingSwitch: null,
            selectedAgent: agent,
            switching: false,
            entries: [],
            switchTo: async () => true
          }}
        />
      </div>
    </div>
  )
}

async function openMenu(frame: HTMLElement): Promise<void> {
  const trigger = frame.querySelector('[aria-haspopup="menu"]')
  trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  await new Promise((resolve) => setTimeout(resolve, 300))
}

export const claudeInCloud = defineFixture({
  width: 420,
  interact: openMenu,
  render: () => <ComposerFrame agent="claude-cloud" />
})

/** An agent whose vendor runs no chats for Orca offers no choice. */
export const noCloud = defineFixture({
  width: 420,
  render: () => <ComposerFrame agent="cursor" />
})

const CAPABILITIES = [
  STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY,
  AGENT_SESSION_CLOUD_WORKERS_RUNTIME_CAPABILITY
] as const

/** A local Claude chat on a host that also runs Claude's cloud chats. */
function sessionIdFor(chosen: AgentSessionCloudWorkers): string {
  return `fixture-run-location-${chosen}`
}

function stubLocalChat(chosen: AgentSessionCloudWorkers): void {
  stubCloudWorkers(sessionIdFor(chosen), chosen)
  setLocalRuntimeCapabilitiesForTests(CAPABILITIES)
  const runtime = window.api.runtime
  Reflect.set(window.api, 'runtime', {
    ...runtime,
    call: (request: Parameters<typeof runtime.call>[0]) =>
      request.method === AGENT_SESSION_AGENTS_METHOD
        ? Promise.resolve({
            id: 'fixture',
            ok: true,
            result: { agents: [{ agent: 'claude-cloud', capabilities: {} }] },
            _meta: {}
          })
        : runtime.call(request)
  })
  void loadHostStructuredAgents(LOCAL_EXECUTION_HOST_ID, CAPABILITIES, null)
}

function LocalComposer({ chosen }: { chosen: AgentSessionCloudWorkers }): React.JSX.Element {
  return (
    <div className="native-chat-appearance flex min-h-[64px] flex-col justify-end bg-chat-pane p-4">
      <div
        data-composer-field
        className="flex min-h-11 items-center rounded-xl border border-chat-composer-border bg-chat-composer-surface px-2.5 py-2 shadow-xs"
      >
        <NativeChatComposerActions
          attachDisabled={false}
          dictationDisabled={false}
          sendDisabled={false}
          isWorking={false}
          isDictating={false}
          isDictationHoldMode={false}
          onAttach={() => {}}
          onDictationToggle={() => {}}
          onDictationHoldStart={() => {}}
          onDictationHoldEnd={() => {}}
          onSend={() => {}}
          sessionOptionsSurface={null}
          sessionOptionsSnapshot={[]}
          harnessSwitch={{
            sessionId: sessionIdFor(chosen),
            activeAgent: 'claude',
            pendingSwitch: null,
            selectedAgent: 'claude',
            switching: false,
            entries: [],
            switchTo: async () => true
          }}
        />
      </div>
    </div>
  )
}

export const localCloudOn = defineFixture({
  setup: () => stubLocalChat('on'),
  width: 420,
  render: () => <LocalComposer chosen="on" />
})
export const localCloudOff = defineFixture({
  setup: () => stubLocalChat('off'),
  width: 420,
  render: () => <LocalComposer chosen="off" />
})
export const localCloudOnMenu = defineFixture({
  setup: () => stubLocalChat('on'),
  width: 420,
  interact: openMenu,
  render: () => (
    <div className="flex min-h-[260px] flex-col justify-end">
      <LocalComposer chosen="on" />
    </div>
  )
})
export const localCloudOnNarrow = defineFixture({
  setup: () => stubLocalChat('on'),
  width: 250,
  render: () => <LocalComposer chosen="on" />
})
