// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatBackgroundTasksStatus } from './NativeChatBackgroundTasksStatus'

afterEach(cleanup)

// A host that predates child views sends only the task rosters.
it('reads work an older host settled as done, not idle', () => {
  render(
    <TooltipProvider>
      <NativeChatBackgroundTasksStatus
        sessionId="chat-1"
        tasks={[]}
        settledTasks={[
          { id: 'task-1', kind: 'agent', name: 'Review the diff', state: 'done', startedAt: 1_000 }
        ]}
        supportsTaskStop
        offersStopAll={false}
        stoppingTaskIds={new Set()}
        stoppingAll={false}
        indicatorActive
        isVisible
        expanded
        onExpandedChange={() => {}}
        onStop={() => {}}
      />
    </TooltipProvider>
  )

  expect(screen.getByRole('button', { name: /^Review the diff .* · Done$/ })).toBeDefined()
})
