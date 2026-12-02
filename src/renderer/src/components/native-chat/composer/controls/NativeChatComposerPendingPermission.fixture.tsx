import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { NativeChatComposerActions } from './NativeChatComposerActions'

const noop = (): void => {}
const paint = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

function pendingPermissionFixture(openMenu: boolean) {
  const snapshot: SessionOptionDescriptor[] = [
    {
      id: 'permissionMode',
      label: 'Permissions',
      category: 'mode',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'pending',
        settingsAgent: 'codex',
        choices: [
          { value: 'ask', label: 'Ask for approval' },
          { value: 'auto', label: 'Approve for me' },
          { value: 'full-access', label: 'Full access' }
        ]
      }
    },
    {
      id: 'model',
      label: 'Model',
      category: 'model',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'gpt-5.4',
        choices: [{ value: 'gpt-5.4', label: 'GPT-5.4' }]
      }
    }
  ]
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => noop,
    setOption: async () => ({ snapshot }),
    invokeAction: async () => ({ snapshot })
  }
  return defineFixture({
    width: 560,
    store: { settings: { ...getDefaultSettings('/home/fixture'), uiLanguage: 'en' } },
    render: () => (
      <div className={openMenu ? 'pt-64' : ''}>
        <div
          data-composer-field
          className="native-chat-appearance rounded-xl border border-chat-composer-border bg-chat-composer-surface p-1.5"
        >
          <NativeChatComposerActions
            attachDisabled={false}
            dictationDisabled
            sendDisabled={false}
            isWorking={false}
            isDictating={false}
            isDictationHoldMode={false}
            onAttach={noop}
            onDictationToggle={noop}
            onDictationHoldStart={noop}
            onDictationHoldEnd={noop}
            onSend={noop}
            sessionOptionsSurface={surface}
            sessionOptionsSnapshot={snapshot}
            agent="codex"
          />
        </div>
      </div>
    ),
    interact: async (frame) => {
      await setRendererUiLanguage('en')
      await paint()
      const pill = frame.querySelector<HTMLButtonElement>(
        '[data-composer-control="permissions"] button[data-permission-pending="true"]'
      )
      if (!pill) {
        throw new Error('The composer must show the pending permission alert pill')
      }
      if (openMenu) {
        pill.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
        await paint()
      }
    }
  })
}

export const pendingAlert = pendingPermissionFixture(false)
export const pendingAlertOpen = pendingPermissionFixture(true)
