// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { HostCpuCoresMeter } from './resource-host-cpu-cores'

afterEach(cleanup)

const SENTENCE = 'The server only delivers 6.5 of the 12 cores you pay for'

const mount = (short: boolean, delivered: number | null = 6.5) =>
  render(
    <TooltipProvider>
      <HostCpuCoresMeter cpu={{ used: 4.8, delivered, cores: 12, short }} />
    </TooltipProvider>
  )

describe('HostCpuCoresMeter', () => {
  it.each([
    ['all cores arriving', 11.9],
    ['no delivery measure', null],
    ['a shortfall not sustained yet', 6.5]
  ])('says one sentence, with no warning and no hatch, on %s', (_name, delivered) => {
    const { container } = mount(false, delivered)
    expect(container.textContent).toBe('CPU4.8 of 12 cores in use')
    expect(container.querySelector('[data-cores-missing]')).toBeNull()
  })

  it('writes why in sight and hatches what is missing once the shortfall is sustained', () => {
    const { container } = mount(true)
    expect(screen.getByText(SENTENCE)).toBeTruthy()
    expect(container.querySelector('[data-cores-missing]')).not.toBeNull()
  })
})
