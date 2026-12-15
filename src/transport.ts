import { request } from 'node:https'
import { BlockList, isIP } from 'node:net'
import type { SyncOptions } from './types'

const DEFAULT_REQUEST_TIMEOUT = 10_000
const DEFAULT_REGISTRY_HOST = 'registry.npmmirror.com'

const MAX_ERROR_LENGTH = 4096

const LOCAL_ADDRESSES = new BlockList()

LOCAL_ADDRESSES.addSubnet('0.0.0.0', 8)
LOCAL_ADDRESSES.addSubnet('10.0.0.0', 8)
LOCAL_ADDRESSES.addSubnet('127.0.0.0', 8)
LOCAL_ADDRESSES.addSubnet('169.254.0.0', 16)
LOCAL_ADDRESSES.addSubnet('172.16.0.0', 12)
LOCAL_ADDRESSES.addSubnet('192.168.0.0', 16)
LOCAL_ADDRESSES.addAddress('::', 'ipv6')
LOCAL_ADDRESSES.addAddress('::1', 'ipv6')
LOCAL_ADDRESSES.addSubnet('fe80::', 10, 'ipv6')
LOCAL_ADDRESSES.addSubnet('fc00::', 7, 'ipv6')

function isUnsafeHost(host: string) {
  const hostname = host.replace(/\.$/u, '')

  switch (isIP(hostname)) {
    case 4:
      return LOCAL_ADDRESSES.check(hostname)
    case 6:
      return LOCAL_ADDRESSES.check(hostname, 'ipv6')
    default:
      return (
        !hostname || hostname === 'localhost' || hostname.endsWith('.localhost')
      )
  }
}

function resolveRegistry(registry?: string) {
  const rawRegistry = (registry ?? DEFAULT_REGISTRY_HOST).trim()

  if (!rawRegistry) {
    throw new Error('Registry host cannot be empty')
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//u.test(rawRegistry)
  const url = hasScheme
    ? new URL(rawRegistry)
    : new URL(`https://${rawRegistry}`)

  if (url.protocol !== 'https:') {
    throw new Error('Registry must use https protocol')
  }

  if (url.username || url.password) {
    throw new Error('Registry must not include credentials')
  }

  if (url.pathname && url.pathname !== '/') {
    throw new Error('Registry must not include path')
  }

  if (url.search || url.hash) {
    throw new Error('Registry must not include query or hash')
  }

  const host = url.hostname.replace(/^\[|\]$/gu, '')

  if (!host) {
    throw new Error('Registry host cannot be empty')
  }

  if (isUnsafeHost(host)) {
    throw new Error('Registry host must be a public host')
  }

  if (url.port === '0') {
    throw new Error('Registry port must be positive')
  }

  return {
    host,
    port: url.port || undefined,
    authority: url.host,
  }
}

export function normalizeRegistryHost(registry?: string): string {
  return resolveRegistry(registry).authority
}

/**
 * Build the npmmirror sync path and safely encode package names.
 * @param packageName - npm package name
 */
export function buildSyncRequestPath(packageName: string): string {
  const encodedPackageName = encodeURIComponent(packageName)

  return `/-/package/${encodedPackageName}/syncs`
}

/**
 * Build sync path for custom target.
 * @param packageName - npm package name
 * @param syncPathTemplate - custom sync path template
 * @returns sync path for custom registry
 */
export function buildCustomSyncRequestPath(
  packageName: string,
  syncPathTemplate?: string,
): string {
  if (typeof syncPathTemplate !== 'string' || !syncPathTemplate) {
    throw new Error(
      'syncPathTemplate is required when target is custom and must contain {packageName}',
    )
  }

  if (!syncPathTemplate.includes('{packageName}')) {
    throw new Error('syncPathTemplate must include {packageName} placeholder')
  }

  if (/[^\x21-\x7E]|#/u.test(syncPathTemplate)) {
    throw new Error(
      'syncPathTemplate must be URL-encoded and contain no fragment',
    )
  }

  if (!syncPathTemplate.startsWith('/')) {
    throw new Error('syncPathTemplate must start with /')
  }

  const encodedPackageName = encodeURIComponent(packageName)

  return syncPathTemplate.replaceAll('{packageName}', encodedPackageName)
}

/**
 * Resolve request method and path for the configured target.
 * @param packageName - npm package name
 * @param options - sync options
 * @returns request method and path
 */
export function resolveSyncRequest(
  packageName: string,
  options: SyncOptions,
): { method: 'PUT' | 'POST' | 'PATCH'; path: string } {
  const { syncMethod: method = 'PUT' } = options

  if (method !== 'PUT' && method !== 'POST' && method !== 'PATCH') {
    throw new Error('syncMethod must be PUT, POST or PATCH')
  }

  if (options.target === 'custom') {
    return {
      method,
      path: buildCustomSyncRequestPath(packageName, options.syncPathTemplate),
    }
  }

  return {
    method,
    path: buildSyncRequestPath(packageName),
  }
}

/**
 * Sync package to npm mirror-compatible registry.
 * @param packageName - npm package name
 * @param options - sync options
 */
export async function syncPackageToRegistry(
  packageName: string,
  options: SyncOptions,
) {
  const timeout = options.timeout ?? DEFAULT_REQUEST_TIMEOUT
  const { host, port } = resolveRegistry(options.registry)
  const { method, path } = resolveSyncRequest(packageName, options)
  let timer: NodeJS.Timeout | undefined

  return new Promise<void>((resolve, reject) => {
    function fail(error: Error) {
      reject(
        new Error(`Failed to sync ${packageName}: ${error.message}`, {
          cause: error,
        }),
      )
    }

    const req = request(
      {
        method,
        path,
        host,
        port,
        protocol: 'https:',
        headers: {
          'content-length': 0,
        },
      },
      res => {
        const success =
          res.statusCode !== undefined &&
          res.statusCode >= 200 &&
          res.statusCode < 300
        let responseBody = ''

        res.on('error', fail)
        res.on('aborted', () => fail(new Error('Response aborted')))
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          if (!success && responseBody.length < MAX_ERROR_LENGTH) {
            responseBody += chunk.slice(
              0,
              MAX_ERROR_LENGTH - responseBody.length,
            )
          }
        })

        res.on('end', () => {
          if (success) {
            resolve()
          } else {
            fail(
              new Error(
                `HTTP ${res.statusCode}${responseBody ? `: ${responseBody}` : ''}`,
              ),
            )
          }
        })
      },
    )

    req.on('error', fail)

    // Bound the entire request, including connection setup and a slow body.
    timer = setTimeout(() => {
      fail(new Error(`Request timeout after ${timeout}ms`))
      req.destroy()
    }, timeout)

    req.end()
  }).finally(() => clearTimeout(timer))
}
