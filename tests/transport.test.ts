import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeRegistryHost, syncPackageToRegistry } from '../src/transport'

const request = vi.hoisted(() =>
  vi.fn<
    (
      _options: object,
      callback: (response: PassThrough) => void,
    ) => EventEmitter
  >(),
)

vi.mock('node:https', () => ({
  request,
}))

describe(syncPackageToRegistry, () => {
  const options = { target: 'npmmirror' } as const
  let response: PassThrough & { statusCode: number }
  const destroy = vi.fn<() => void>()

  beforeEach(() => {
    response = Object.assign(new PassThrough(), { statusCode: 202 })
    request.mockImplementation((_options, callback) =>
      Object.assign(new EventEmitter(), {
        destroy,
        end: () => callback(response),
      }),
    )
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('preserves the registry port and drains a successful response', async () => {
    const result = syncPackageToRegistry('@scope/pkg', {
      target: 'custom',
      registry: 'https://registry.example.com:8443',
      syncMethod: 'POST',
      syncPathTemplate: '/sync/{packageName}',
    })

    response.end('accepted')
    await expect(result).resolves.toBeUndefined()
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'registry.example.com',
        port: '8443',
        method: 'POST',
        path: '/sync/%40scope%2Fpkg',
      }),
      expect.any(Function),
    )
  })

  it('limits the error body included in a failed response', async () => {
    response.statusCode = 503
    const result = syncPackageToRegistry('pkg', options)

    response.end('busy' + 'x'.repeat(5000) + 'tail')
    await expect(result).rejects.toThrow('HTTP 503: busy')
    await expect(result).rejects.not.toThrow('tail')
  })

  it.each(['error', 'aborted'])(
    'rejects an interrupted response on %s',
    async event => {
      const result = syncPackageToRegistry('pkg', options)

      response.emit(event, new Error('interrupted'))
      await expect(result).rejects.toThrow('Failed to sync pkg')
    },
  )

  it('ends a request even when data keeps arriving', async () => {
    vi.useFakeTimers()
    const result = syncPackageToRegistry('pkg', { ...options, timeout: 1000 })

    response.write('partial')
    vi.advanceTimersByTime(1000)
    await expect(result).rejects.toThrow('Request timeout after 1000ms')
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('clears the deadline on completion', async () => {
    vi.useFakeTimers()
    const result = syncPackageToRegistry('pkg', options)

    response.end()
    await result
    vi.advanceTimersByTime(20000)
    expect(destroy).not.toHaveBeenCalled()
  })

  it.each(['[::1]', 'localhost.', '192.168.1.1'])(
    'rejects local registry %s',
    host => {
      expect(() => normalizeRegistryHost(host)).toThrow('public host')
    },
  )
})
