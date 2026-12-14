// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentCliUpdateList,
  type AgentCliUpdateGroup,
  type AgentCliUpdateRow
} from './AgentCliUpdateList'

const prevApi = window.api

const makeRow = (
  agent: AgentCliUpdateRow['agent'],
  overrides: Partial<AgentCliUpdateRow> = {}
): AgentCliUpdateRow => ({
  hostKey: '',
  agent,
  update: {
    agent,
    installedVersion: '0.18.0',
    latestVersion: '1.0.3',
    command: `${agent} update`,
    runnable: true
  },
  run: null,
  ...overrides
})

describe('AgentCliUpdateList', () => {
  afterEach(() => {
    cleanup()
    window.api = prevApi
    vi.restoreAllMocks()
  })

  it('stays dismissible while updating, hides manual commands behind Copy + trailing disclosure, and toggles failed error drawer', async () => {
    const writeClipboardText = vi.fn(async () => {})
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests stub only clipboard write.
    window.api = {
      ...window.api,
      ui: { ...window.api?.ui, writeClipboardText }
    } as unknown as typeof window.api

    const onUpdate = vi.fn()
    const onUpdateAll = vi.fn()
    const onDismiss = vi.fn()

    const groups: AgentCliUpdateGroup[] = [
      {
        hostKey: '',
        label: null,
        rows: [
          makeRow('codex', { run: { phase: 'running' } }),
          makeRow('omp', {
            run: {
              phase: 'failed',
              output: 'npm ERR! EACCES: permission denied',
              finishedAt: 1000
            }
          }),
          makeRow('kimi', {
            update: {
              agent: 'kimi',
              installedVersion: '0.18.0',
              latestVersion: '2.10.0',
              command: 'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash',
              runnable: false
            }
          })
        ]
      }
    ]

    render(
      <AgentCliUpdateList
        groups={groups}
        onUpdate={onUpdate}
        onUpdateAll={onUpdateAll}
        onDismiss={onDismiss}
      />
    )

    // Header dismiss works even while an update is running.
    expect(screen.getByText('CLI updates')).toBeTruthy()
    expect(screen.getByText('This computer')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)

    // Single failed row does NOT render a redundant footer "Retry failed (1)" button.
    expect(screen.queryByRole('button', { name: /Retry failed/i })).toBeNull()

    // Manual command is hidden by default behind Copy + trailing disclosure chevron.
    expect(screen.queryByText(/curl -fsSL/)).toBeNull()
    expect(screen.getByText('→ 2.10.0')).toBeTruthy()

    const showCmd = screen.getByRole('button', { name: /Show command/i })
    expect(showCmd.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(showCmd)
    expect(showCmd.getAttribute('aria-expanded')).toBe('true')
    const cmdId = showCmd.getAttribute('aria-controls')!
    expect(document.getElementById(cmdId)?.textContent).toContain(
      'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash'
    )

    // Copy transitions button to Copied.
    fireEvent.click(screen.getByRole('button', { name: /Copy, Kimi Code/i }))
    await act(() => Promise.resolve())
    expect(writeClipboardText).toHaveBeenCalledWith(
      'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash'
    )
    expect(screen.getByRole('button', { name: /Copied, Kimi Code/i })).toBeTruthy()

    // Clicking Failed toggles the inline error details drawer.
    expect(screen.queryByText(/EACCES/)).toBeNull()
    const failedBtn = screen.getByRole('button', { name: /Failed, OMP/i })
    expect(failedBtn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(failedBtn)
    expect(failedBtn.getAttribute('aria-expanded')).toBe('true')
    const errId = failedBtn.getAttribute('aria-controls')!
    expect(document.getElementById(errId)?.textContent).toContain('EACCES: permission denied')
  })

  it('gates Retry failed (N) to failed.length > 1 and Update all (N) to startable.length > 1 across hosts', () => {
    const onUpdate = vi.fn()
    const onUpdateAll = vi.fn()
    const onRetryFailed = vi.fn()
    const onDismiss = vi.fn()

    const { rerender } = render(
      <AgentCliUpdateList
        groups={[
          {
            hostKey: '',
            label: 'This computer',
            rows: [
              makeRow('claude', {
                run: { phase: 'failed', output: 'err 1', finishedAt: 1 }
              })
            ]
          },
          {
            hostKey: 'build-box',
            label: 'build-box',
            rows: [
              makeRow('codex', {
                hostKey: 'build-box',
                run: { phase: 'failed', output: 'err 2', finishedAt: 2 }
              })
            ]
          }
        ]}
        onUpdate={onUpdate}
        onUpdateAll={onUpdateAll}
        onRetryFailed={onRetryFailed}
        onDismiss={onDismiss}
      />
    )

    expect(screen.getByText('2 machines')).toBeTruthy()
    // Grouped by CLI, each computer shows under both CLIs.
    expect(screen.getAllByText('This computer')).toHaveLength(2)
    expect(screen.getAllByText('build-box')).toHaveLength(2)
    const retryAll = screen.getByRole('button', { name: 'Retry failed (2)' })
    expect(screen.queryByRole('button', { name: /Update all/i })).toBeNull()
    fireEvent.click(retryAll)
    expect(onRetryFailed).toHaveBeenCalledTimes(1)

    rerender(
      <AgentCliUpdateList
        groups={[
          {
            hostKey: '',
            label: null,
            rows: [makeRow('claude'), makeRow('codex')]
          }
        ]}
        onUpdate={onUpdate}
        onUpdateAll={onUpdateAll}
        onDismiss={onDismiss}
      />
    )

    const updateAll = screen.getByRole('button', { name: 'Update all (2)' })
    expect(screen.queryByRole('button', { name: /Retry failed/i })).toBeNull()
    fireEvent.click(updateAll)
    expect(onUpdateAll).toHaveBeenCalledTimes(1)
  })

  it('renders a flush-left All CLIs up to date empty state with dismiss', () => {
    const onDismiss = vi.fn()
    render(
      <AgentCliUpdateList
        groups={[]}
        onUpdate={vi.fn()}
        onUpdateAll={vi.fn()}
        onDismiss={onDismiss}
      />
    )
    expect(screen.getByText('CLI updates')).toBeTruthy()
    expect(screen.getByText('All CLIs up to date')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('AgentCliUpdateList grouped by provider', () => {
  afterEach(cleanup)

  const row = (hostKey: string): AgentCliUpdateRow => ({ ...makeRow('claude'), hostKey })
  const groups = (): AgentCliUpdateGroup[] => [
    { hostKey: '', label: 'Mac', rows: [row('')], status: 'checked' },
    { hostKey: 'vps', label: 'VPS', rows: [row('vps')], status: 'checked' }
  ]

  it('groups one provider and updates both hosts', () => {
    const onUpdate = vi.fn()
    render(<AgentCliUpdateList groups={groups()} onUpdate={onUpdate} onUpdateAll={() => {}} />)
    expect(screen.getAllByText('Claude Code')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /Update all/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Update both/ }))
    expect(onUpdate.mock.calls.map(([value]) => value.hostKey)).toEqual(['', 'vps'])
  })

  it('shows a partial failure alongside the successful host', () => {
    const items = groups()
    items[0] = { ...items[0]!, rows: [], updated: { claude: true } }
    items[1] = {
      ...items[1]!,
      rows: [{ ...row('vps'), run: { phase: 'failed', output: 'failed', finishedAt: 1 } }]
    }
    render(<AgentCliUpdateList groups={items} onUpdate={() => {}} onUpdateAll={() => {}} />)
    expect(screen.getByText('Updated')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Failed/ })).toBeTruthy()
  })

  it('shows offline hosts without starting stale updates', () => {
    const items = groups()
    items[1] = { ...items[1]!, rows: [], status: 'offline' }
    render(<AgentCliUpdateList groups={items} onUpdate={() => {}} onUpdateAll={() => {}} />)
    expect(screen.getByText('Offline')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Update both/ })).toBeNull()
    expect(screen.getByText('VPS')).toBeTruthy()
  })
})
