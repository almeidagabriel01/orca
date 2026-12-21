// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  ExtraUsageBalance,
  ProviderRateLimits
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { formatCurrencyAmount } from '../../../../../shared/agent-usage/display/currency-format'
import * as usageSections from '../composition/status-bar-usage-sections'
import { getOwnerUsageRowChips } from '../composition/status-bar-usage-chips'
import { ProviderSegment } from './StatusBarProviderSegment'
import { UsageOverflowChip } from './usage-overflow-chip'
import { usedSections, windowWordLabel } from './usage-headline-sections'
import { translate } from '@/i18n/i18n'

vi.mock('../composition/status-bar-usage-sections', async (importOriginal) => {
  const actual = await importOriginal<typeof usageSections>()
  return { ...actual, getStatusBarUsageSections: vi.fn(actual.getStatusBarUsageSections) }
})

const FABLE: ProviderRateLimits = {
  provider: 'claude',
  status: 'ok',
  session: null,
  weekly: null,
  fableWeekly: { usedPercent: 96, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
  updatedAt: 1,
  error: null
}

beforeEach(() => vi.mocked(usageSections.getStatusBarUsageSections).mockClear())
afterEach(cleanup)

function chipTitle(container: HTMLElement): string | null {
  return container.firstElementChild?.getAttribute('title') ?? null
}

it('titles a compact chip from the sections it already derived', () => {
  const { container } = render(
    <ProviderSegment p={FABLE} mode="compact" display="used" hostLabel="build-box" />
  )
  expect(chipTitle(container)).toBe('Claude Fable 96% used\nbuild-box')
  expect(usageSections.getStatusBarUsageSections).toHaveBeenCalledTimes(1)
})

it('builds no tooltip for an off-layout measuring chip', () => {
  const { container } = render(
    <ProviderSegment p={FABLE} mode="compact" display="used" measuring countdownActive={false} />
  )
  expect(chipTitle(container)).toBeNull()
  expect(usageSections.getStatusBarUsageSections).toHaveBeenCalledTimes(1)
})

it('keeps naming hidden providers in the overflow chip tooltip', () => {
  const { container } = render(
    <UsageOverflowChip hidden={[{ p: FABLE }]} chipCount={2} display="used" />
  )
  expect(chipTitle(container)).toBe('Also: Claude Fable 96% used')
})

it('renders Antigravity account chip with 5h/7d labels, activity ring, and per-window bars', () => {
  const agy: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini 5h',
        group: 'Gemini',
        usedPercent: 32,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Gemini wk',
        group: 'Gemini',
        usedPercent: 84,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT 5h',
        group: 'Claude/GPT',
        usedPercent: 10,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }
  const { container } = render(
    <ProviderSegment
      p={agy}
      accountLabel="gabriel"
      selected
      mode="verbose"
      windows="both"
      showAntigravityClaudeGpt={false}
      display="used"
      sessions={[
        {
          key: 'chat:agy-1',
          provider: 'antigravity',
          account: { kind: 'selected' },
          state: 'working',
          title: 'VPS worker',
          workspaceId: 'ws-1',
          since: 1,
          open: { kind: 'chat', workspaceId: 'ws-1', sessionId: 'agy-1' }
        }
      ]}
    />
  )
  expect(container.querySelector('[data-usage-account-chip]')).not.toBeNull()
  expect(container.querySelector('[data-usage-activity="working"]')).not.toBeNull()
  expect(container.textContent).toContain('gabriel')
  expect(container.textContent).toContain('5h')
  expect(container.textContent).toContain('32%')
  expect(container.textContent).toContain('7d')
  expect(container.textContent).toContain('84%')
  expect(container.textContent).not.toContain('Gemini')
  // Wide account chips render a progress bar per window, matching Claude's ChipWindow layout.
  expect(container.querySelectorAll('[data-usage-bar]').length).toBe(2)
})

it('filters status bar windows to both, session, or weekly across Claude, Codex, and Antigravity', () => {
  const claude: ProviderRateLimits = {
    provider: 'claude',
    status: 'ok',
    session: { usedPercent: 12, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 41, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null
  }
  const codex: ProviderRateLimits = {
    provider: 'codex',
    status: 'ok',
    session: { usedPercent: 20, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 55, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null
  }
  const agy: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini 5h',
        group: 'Gemini',
        usedPercent: 32,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Gemini wk',
        group: 'Gemini',
        usedPercent: 84,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }

  for (const [provider, sessionPct, weeklyPct] of [
    [claude, '12%', '41%'],
    [codex, '20%', '55%'],
    [agy, '32%', '84%']
  ] as const) {
    const both = render(
      <ProviderSegment
        p={provider}
        accountLabel="acct"
        selected
        mode="verbose"
        windows="both"
        display="used"
      />
    )
    expect(both.container.textContent).toContain('5h')
    expect(both.container.textContent).toContain(sessionPct)
    expect(both.container.textContent).toContain('7d')
    expect(both.container.textContent).toContain(weeklyPct)
    both.unmount()

    const sessionOnly = render(
      <ProviderSegment
        p={provider}
        accountLabel="acct"
        selected
        mode="verbose"
        windows="session"
        display="used"
      />
    )
    expect(sessionOnly.container.textContent).toContain('5h')
    expect(sessionOnly.container.textContent).toContain(sessionPct)
    expect(sessionOnly.container.textContent).not.toContain('7d')
    sessionOnly.unmount()

    const weeklyOnly = render(
      <ProviderSegment
        p={provider}
        accountLabel="acct"
        selected
        mode="verbose"
        windows="weekly"
        display="used"
      />
    )
    expect(weeklyOnly.container.textContent).toContain('7d')
    expect(weeklyOnly.container.textContent).toContain(weeklyPct)
    expect(weeklyOnly.container.textContent).not.toContain('5h')
    weeklyOnly.unmount()
  }
})

it('formats Antigravity modal labels as Session/Weekly for Gemini and Claude/GPT Session/Weekly', () => {
  const agy: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini 5h',
        group: 'Gemini',
        usedPercent: 32,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Gemini wk',
        group: 'Gemini',
        usedPercent: 84,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT 5h',
        group: 'Claude/GPT',
        usedPercent: 0,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT wk',
        group: 'Claude/GPT',
        usedPercent: 50,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }
  const labels = usedSections(agy, translate).map((section) =>
    windowWordLabel(agy, section, translate)
  )
  expect(labels).toEqual(['Session', 'Weekly', 'Claude/GPT Session', 'Claude/GPT Weekly'])
})

it('toggles Claude Fable and Antigravity Claude/GPT secondary pools with window filter', () => {
  const claudeWithFable: ProviderRateLimits = {
    provider: 'claude',
    status: 'ok',
    session: { usedPercent: 7, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 41, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    fableWeekly: { usedPercent: 18, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null
  }
  const agyWithSecondary: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini 5h',
        group: 'Gemini',
        usedPercent: 32,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Gemini wk',
        group: 'Gemini',
        usedPercent: 84,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT 5h',
        group: 'Claude/GPT',
        usedPercent: 15,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT wk',
        group: 'Claude/GPT',
        usedPercent: 50,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }

  const claudeOn = render(
    <ProviderSegment
      p={claudeWithFable}
      accountLabel="Beyond"
      selected
      mode="verbose"
      windows="both"
      showFable
      display="used"
    />
  )
  expect(claudeOn.container.textContent).toContain('Fable')
  expect(claudeOn.container.textContent).toContain('18%')
  claudeOn.unmount()

  const claudeSessionOnly = render(
    <ProviderSegment
      p={claudeWithFable}
      accountLabel="Beyond"
      selected
      mode="verbose"
      windows="session"
      showFable
      display="used"
    />
  )
  expect(claudeSessionOnly.container.textContent).not.toContain('Fable')
  claudeSessionOnly.unmount()

  const claudeOff = render(
    <ProviderSegment
      p={claudeWithFable}
      accountLabel="Beyond"
      selected
      mode="verbose"
      windows="both"
      showFable={false}
      display="used"
    />
  )
  expect(claudeOff.container.textContent).not.toContain('Fable')
  claudeOff.unmount()

  const agyBoth = render(
    <ProviderSegment
      p={agyWithSecondary}
      accountLabel="gabriel"
      selected
      mode="verbose"
      windows="both"
      showAntigravityClaudeGpt
      display="used"
    />
  )
  expect(agyBoth.container.textContent).toContain('Claude/GPT 5h')
  expect(agyBoth.container.textContent).toContain('Claude/GPT 7d')
  agyBoth.unmount()

  const agyWeekly = render(
    <ProviderSegment
      p={agyWithSecondary}
      accountLabel="gabriel"
      selected
      mode="verbose"
      windows="weekly"
      showAntigravityClaudeGpt
      display="used"
    />
  )
  expect(agyWeekly.container.textContent).toContain('Claude/GPT 7d')
  expect(agyWeekly.container.textContent).not.toContain('Claude/GPT 5h')
  agyWeekly.unmount()

  const agyOff = render(
    <ProviderSegment
      p={agyWithSecondary}
      accountLabel="gabriel"
      selected
      mode="verbose"
      windows="both"
      showAntigravityClaudeGpt={false}
      display="used"
    />
  )
  expect(agyOff.container.textContent).not.toContain('Claude/GPT')
  agyOff.unmount()
})

it('keeps Antigravity in accountRows when Local Mac currentAccount is unread and hides Claude/GPT in both account and grouped-pool chips when disabled', () => {
  const agy: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini 5h',
        group: 'Gemini',
        usedPercent: 27,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Gemini wk',
        group: 'Gemini',
        usedPercent: 97,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT 5h',
        group: 'Claude/GPT',
        usedPercent: 0,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT wk',
        group: 'Claude/GPT',
        usedPercent: 50,
        windowMinutes: 10_080,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }

  const unreadWithEmail = getOwnerUsageRowChips({
    ownerUsage: {
      owner: null,
      remoteOwner: null,
      accounts: null,
      refreshRemote: async () => undefined,
      rateLimits: {
        claude: null,
        codex: null,
        gemini: null,
        opencodeGo: null,
        kimi: null,
        antigravity: agy,
        minimax: null,
        grok: null,
        cursor: null,
        copilot: null,
        zcode: null,
        muse: null,
        deepseek: null,
        mistralVibe: null,
        copilotAuthConfigured: false,
        minimaxCookieConfigured: false,
        minimaxApiKeyConfigured: false,
        opencodeGoApiKeyConfigured: false,
        grokAuthConfigured: false,
        cursorAuthConfigured: false,
        claudeTarget: { runtime: 'host', wslDistro: null },
        codexTarget: { runtime: 'host', wslDistro: null },
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: []
      }
    },
    settings: null,
    providers: [agy],
    accounts: 'all',
    localRosters: {
      antigravity: {
        accounts: [],
        activeAccountId: null,
        selectedAccountId: null,
        currentAccount: {
          email: null,
          subject: null,
          authMethod: '',
          identityKnown: false,
          unread: true,
          lastKnownEmail: 'gabriel@example.com'
        }
      }
    }
  })
  expect(unreadWithEmail.usageChips).toHaveLength(1)
  expect(unreadWithEmail.usageChips[0]?.accountLabel).toBe('gabriel')

  const unreadChip = render(
    <ProviderSegment
      p={agy}
      accountLabel={unreadWithEmail.usageChips[0]?.accountLabel}
      selected
      mode="verbose"
      windows="both"
      showAntigravityClaudeGpt={false}
      display="used"
    />
  )
  expect(unreadChip.container.textContent).toContain('gabriel')
  expect(unreadChip.container.textContent).toContain('5h')
  expect(unreadChip.container.textContent).toContain('7d')
  expect(unreadChip.container.textContent).not.toContain('Claude/GPT')
  unreadChip.unmount()

  const groupedOff = render(
    <ProviderSegment
      p={agy}
      mode="verbose"
      windows="both"
      showAntigravityClaudeGpt={false}
      display="used"
    />
  )
  expect(groupedOff.container.textContent).toContain('Gemini')
  expect(groupedOff.container.textContent).not.toContain('Claude/GPT')
  groupedOff.unmount()
})

it('renders provider icon before 11px alert with hover title on refresh errors', () => {
  const opencodeError: ProviderRateLimits = {
    provider: 'opencode-go',
    status: 'error',
    session: null,
    weekly: null,
    updatedAt: 1,
    error: 'HTTP 500'
  }
  const { container } = render(<ProviderSegment p={opencodeError} mode="compact" display="used" />)
  const chip = container.firstElementChild
  expect(chip?.getAttribute('title')).toBe('OpenCode Go: Refresh failed')
  const svgs = [...(chip?.querySelectorAll('svg') ?? [])]
  expect(svgs).toHaveLength(2)
  // Provider icon precedes the alert icon, and the OpenCode icon uses currentColor without duplicate clip/mask IDs.
  expect(svgs[0]?.getAttribute('role')).toBeNull()
  expect(svgs[0]?.querySelector('#oc-clip')).toBeNull()
  expect(svgs[1]?.getAttribute('role')).toBe('img')
  expect(svgs[1]?.getAttribute('aria-label')).toBe('OpenCode Go: Refresh failed')
  expect(svgs[1]?.getAttribute('width')).toBe('11')
  expect(svgs[1]?.getAttribute('height')).toBe('11')
})

it('shows -- for Antigravity on switch/sign-out and keeps ··· for other providers', () => {
  const agySwitching: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'fetching',
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null
  }
  const agySignedOut: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'unavailable',
    session: null,
    weekly: null,
    updatedAt: 1,
    error: 'Sign in with agy',
    usageMetadata: { failureKind: 'missing-credentials' }
  }
  const claudeSwitching: ProviderRateLimits = {
    provider: 'claude',
    status: 'fetching',
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null
  }

  const switching = render(<ProviderSegment p={agySwitching} mode="compact" display="used" />)
  expect(switching.container.textContent).toBe('--')
  switching.unmount()

  const signedOut = render(<ProviderSegment p={agySignedOut} mode="compact" display="used" />)
  expect(signedOut.container.textContent).toBe('--')
  expect(chipTitle(signedOut.container)).toBe('Antigravity: not signed in')
  signedOut.unmount()

  const claude = render(<ProviderSegment p={claudeSwitching} mode="compact" display="used" />)
  expect(claude.container.textContent).toBe('···')
})

it('renders a theme-aware SVG icon for Grok instead of an opaque favicon img', () => {
  const grok: ProviderRateLimits = {
    provider: 'grok',
    status: 'ok',
    session: { usedPercent: 16, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: 1,
    error: null
  }
  const { container } = render(<ProviderSegment p={grok} mode="compact" display="used" />)
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('svg')).not.toBeNull()
})

it('keeps a regular window countdown out of the compact title', () => {
  const { container } = render(
    <ProviderSegment
      p={{
        ...FABLE,
        fableWeekly: null,
        weekly: {
          usedPercent: 96,
          windowMinutes: 10_080,
          resetsAt: Date.UTC(2026, 0, 4, 19),
          resetDescription: null
        }
      }}
      mode="compact"
      display="used"
    />
  )
  expect(chipTitle(container)).toBe('Claude 96% used')
})

const ZEN_BALANCE: ExtraUsageBalance = {
  enabled: true,
  disabledReason: null,
  resetsAt: null,
  unit: 'currency',
  balance: 12,
  currencyCode: 'USD',
  spent: null,
  spendLimit: null,
  spentPercent: null
}

const OPENCODE_BALANCE_ONLY: ProviderRateLimits = {
  provider: 'opencode-go',
  status: 'ok',
  session: null,
  weekly: null,
  updatedAt: 1,
  error: null,
  extraUsage: ZEN_BALANCE
}

it('shows an extra-usage balance when there is no usage window to show (#62244)', () => {
  const { container } = render(
    <ProviderSegment p={OPENCODE_BALANCE_ONLY} mode="compact" display="used" />
  )
  const balance = `${formatCurrencyAmount(12, 'USD')} bal`
  expect(container.textContent).toBe(balance)
  expect(chipTitle(container)).toBe(`OpenCode Go ${balance}`)
})

it('hides a disabled extra-usage balance on a balance-only chip', () => {
  const disabled: ProviderRateLimits = {
    ...OPENCODE_BALANCE_ONLY,
    extraUsage: { ...ZEN_BALANCE, enabled: false }
  }
  const { container } = render(<ProviderSegment p={disabled} mode="compact" display="used" />)
  expect(container.textContent).not.toContain('bal')
  expect(chipTitle(container)).toBeNull()
})
