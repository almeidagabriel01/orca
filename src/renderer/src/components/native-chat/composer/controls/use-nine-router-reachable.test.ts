// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useNineRouterReachable } from './use-nine-router-reachable'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('is null, then follows whether the port answers, re-probing every 15 s', async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({})
  vi.stubGlobal('fetch', fetchMock)
  const { result, unmount } = renderHook(() => useNineRouterReachable())
  expect(result.current).toBeNull()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(result.current).toBe(false)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15_000)
  })
  expect(result.current).toBe(true)
  expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:20128/api/health')
  unmount()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
