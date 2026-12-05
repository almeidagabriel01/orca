import { expect, it } from 'vitest'
import { NINE_ROUTER_BASE_URL } from './nine-router-contract'
import { resolveNineRouterBaseUrl, resolveNineRouterRefreshMs } from './nine-router-settings'

it('keeps a valid http(s) origin and defaults anything else', () => {
  expect(resolveNineRouterBaseUrl('http://127.0.0.1:20999/')).toBe('http://127.0.0.1:20999')
  expect(resolveNineRouterBaseUrl(' https://r.example/x ')).toBe('https://r.example')
  for (const bad of [undefined, '', 'ftp://x', 'nope', 3]) {
    expect(resolveNineRouterBaseUrl(bad)).toBe(NINE_ROUTER_BASE_URL)
  }
})

it('clamps the refresh interval and defaults to 60s', () => {
  expect(resolveNineRouterRefreshMs(undefined)).toBe(60_000)
  expect(resolveNineRouterRefreshMs(1)).toBe(10_000)
  expect(resolveNineRouterRefreshMs(99999)).toBe(3_600_000)
  expect(resolveNineRouterRefreshMs(30)).toBe(30_000)
})
