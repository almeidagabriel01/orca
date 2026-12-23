/** True when more than 15% of the machine's cores do not arrive. */
export function isCpuCoreShortfall(delivered: number, cores: number): boolean {
  return delivered < cores * (1 - 0.15)
}
