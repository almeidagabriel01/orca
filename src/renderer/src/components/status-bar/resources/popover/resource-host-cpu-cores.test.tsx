// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { parseHostMachineTotals } from '../../host-connections/runtime-host-resources'
import { HostCpuCoresMeter } from './resource-host-cpu-cores'

beforeAll(async () => {
  await i18n.changeLanguage(await loadRendererUiLanguage('pt'))
})
afterEach(cleanup)
// Why: unit files share one i18n instance, and the others assert English.
afterAll(async () => {
  await i18n.changeLanguage('en')
})

// The host snapshot in, the card's words and bar out.
function mount(cpuCoreCount: number, cpuDelivery: unknown) {
  const { hostCores } = parseHostMachineTotals({
    cpuCoreCount,
    cpuUsagePercent: 37,
    cpuDelivery
  })
  if (!hostCores) {
    throw new Error('no cores to show')
  }
  const { container } = render(
    <TooltipProvider>
      <HostCpuCoresMeter cpu={hostCores} />
    </TooltipProvider>
  )
  return {
    text: container.textContent,
    bar: container.querySelector<HTMLElement>('[role="img"] > div')?.style.width
  }
}

const sixUsed = (delivered: number, short = false) => ({ used: 6, delivered, short })

describe('HostCpuCoresMeter', () => {
  it.each([
    ['all 12 arrive', 12, sixUsed(12), 'CPU6,0 de 12 núcleos em uso · 50%', '50%'],
    ['8 of 12 arrive', 12, sixUsed(8), 'CPU6,0 de 8 núcleos em uso · 75%', '75%'],
    ['6 of 12 arrive', 12, sixUsed(6), 'CPU6,0 de 6 núcleos em uso · 100%', '100%'],
    ['11.8 of 12 arrive', 12, sixUsed(11.8), 'CPU6,0 de 12 núcleos em uso · 50%', '50%'],
    ['a total that is not whole', 12, sixUsed(6.5), 'CPU6,0 de 6,5 núcleos em uso · 92%', '92%'],
    ['a total a hair off whole', 12, sixUsed(7.96), 'CPU6,0 de 8 núcleos em uso · 75%', '75%'],
    ['an 8-core machine', 8, sixUsed(8), 'CPU6,0 de 8 núcleos em uso · 75%', '75%'],
    ['no delivery measure', 10, null, 'CPU3,7 de 10 núcleos em uso · 37%', '37%']
  ])('reads cores in use of the real total: %s', (_name, cores, delivery, text, bar) => {
    expect(mount(cores, delivery)).toEqual({ text, bar })
  })

  it('writes why in sight once the shortfall is sustained', () => {
    expect(mount(12, sixUsed(8, true)).text).toBe(
      'CPU6,0 de 8 núcleos em uso · 75%O servidor só entrega 8 dos 12 núcleos contratados'
    )
  })
})
