import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { toArray } from '@ntnyq/utils'
import c from 'tinyrainbow'
import { createSyncCache } from './cache'
import { detectPackages } from './detect'
import {
  normalizeRegistryHost,
  resolveSyncRequest,
  syncPackageToRegistry,
} from './transport'
import type { DetectOptions, SyncOptions } from './types'
import { assertSyncTarget } from './utils'

const DEFAULT_RETRY = 3
const DEFAULT_RETRY_DELAY = 1000
const DEFAULT_CONCURRENCY = 5
const MAX_TIMER_DELAY = 2 ** 31 - 1

function validateLimits(options: SyncOptions) {
  for (const [key, min, max] of [
    ['retry', 0, Number.MAX_SAFE_INTEGER],
    ['retryDelay', 0, MAX_TIMER_DELAY],
    ['concurrency', 1, Number.MAX_SAFE_INTEGER],
    ['timeout', 1, MAX_TIMER_DELAY],
  ] as const) {
    const value = options[key]

    if (
      value !== undefined &&
      (!Number.isSafeInteger(value) || value < min || value > max)
    ) {
      throw new Error(`${key} must be an integer between ${min} and ${max}`)
    }
  }
}

/**
 * Sync package with retry mechanism
 * @param packageName - package name
 * @param options - sync options
 */
async function syncPackageWithRetry(packageName: string, options: SyncOptions) {
  const maxRetries = options.retry ?? DEFAULT_RETRY
  const retryDelay = options.retryDelay ?? DEFAULT_RETRY_DELAY
  const { verbose, silent, debug } = options

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (debug && !silent) {
      console.log(
        c.dim(
          `  Attempting ${packageName} (${attempt + 1}/${maxRetries + 1})...`,
        ),
      )
    }

    try {
      await syncPackageToRegistry(packageName, options)
      break
    } catch (error) {
      const isLastAttempt = attempt === maxRetries

      if (debug && !silent) {
        console.log(
          c.yellow(
            `  Attempt ${attempt + 1} failed for ${packageName}: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
      }

      if (isLastAttempt) {
        if (verbose && !silent) {
          console.log(
            c.red(
              `  ✗ ${packageName}: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
        }

        throw error
      }

      // Exponential backoff
      const waitTime =
        retryDelay === 0
          ? 0
          : Math.min(MAX_TIMER_DELAY, retryDelay * 2 ** attempt)

      if (debug && !silent) {
        console.log(c.dim(`  Waiting ${waitTime}ms before retry...`))
      }

      await delay(waitTime)
    }
  }

  if (verbose && !silent) {
    console.log(c.green(`  ✓ ${packageName}`))
  }
}

/**
 * Run hooks once per package and preserve the sync result if afterSync fails.
 */
async function syncPackage(packageName: string, options: SyncOptions) {
  const { beforeSync, afterSync, silent } = options
  let syncError: Error | undefined

  try {
    if (beforeSync) {
      await beforeSync(packageName)
    }

    await syncPackageWithRetry(packageName, options)
  } catch (error) {
    syncError = error instanceof Error ? error : new Error(String(error))
  }

  try {
    if (syncError) {
      await afterSync?.(packageName, syncError)
    } else {
      await afterSync?.(packageName)
    }
  } catch (error) {
    if (!silent) {
      console.warn(
        c.yellow(
          `Warning: afterSync failed for ${packageName}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
    }
  }

  if (syncError) {
    throw syncError
  }
}

/**
 * Sync npm packages release to a mirror site
 *
 * @param input - package names
 * @param options - sync options {@link SyncOptions}
 * @returns a Promise that resolves when syncing is complete
 *
 * @example
 *
 * ```ts
 * import { syncNpmPackages } from 'sync-npm-packages'
 *
 * // single package
 * await syncNpmPackages('package-foobar', { target: 'npmmirror' })
 *
 * // multiple packages
 * await syncNpmPackages(['package-foo', 'package-bar'], { target: 'npmmirror' })
 * ```
 */
export async function syncNpmPackages(
  input: string | string[],
  options: SyncOptions,
) {
  const packages = new Map(toArray(input).map(name => [name, undefined]))

  await syncPackages(packages, options)
}

/**
 * Validate configuration before hooks, retries and cache access. The CLI
 * also uses this step for dry runs.
 */
function validateSyncOptions(options: SyncOptions, count: number) {
  assertSyncTarget(options.target)
  validateLimits(options)

  if (
    options.cache &&
    options.cacheDir !== undefined &&
    (typeof options.cacheDir !== 'string' || !options.cacheDir.trim())
  ) {
    throw new Error('cacheDir must be a non-empty string')
  }

  try {
    resolveSyncRequest('package', options)

    return normalizeRegistryHost(options.registry)
  } catch (error) {
    throw new Error(
      `Failed to sync ${count} package(s): ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
}

export async function syncPackages(
  packages: Map<string, string | undefined>,
  options: SyncOptions,
) {
  const { silent, verbose, dry, concurrency = DEFAULT_CONCURRENCY } = options

  const registry = validateSyncOptions(options, packages.size)

  for (const name of packages.keys()) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('Package names must be non-empty strings')
    }
  }

  if (!packages.size) {
    return []
  }

  const cache = options.cache
    ? createSyncCache({ ...options, registry })
    : undefined
  const errors: { package: string; error: Error }[] = []
  const entries = packages.entries()
  const skipped = new Set<string>()
  let completed = 0

  if (!silent && verbose && !dry) {
    console.log(
      c.dim(
        `\nSyncing ${packages.size} package(s) with concurrency ${concurrency}...\n`,
      ),
    )
  }

  async function worker() {
    for (const [name, version] of entries) {
      if (cache && (await cache.has(name, version))) {
        skipped.add(name)
      } else if (!dry) {
        try {
          await syncPackage(name, options)

          if (cache) {
            await cache.save(name, version)
          }
        } catch (error) {
          errors.push({
            package: name,
            error: error instanceof Error ? error : new Error(String(error)),
          })
        }
      }

      completed++

      if (!silent && !verbose && !dry) {
        process.stdout.write(
          `\r${c.dim(`Progress: ${completed}/${packages.size}`)} ${c.green('✓'.repeat(Math.floor((completed / packages.size) * 20)))}`,
        )
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, packages.size) }, worker),
  )

  if (dry) {
    return [...packages.keys()].filter(name => !skipped.has(name))
  }

  if (!silent && !verbose) {
    process.stdout.write('\n')
  }

  if (!silent && verbose && skipped.size) {
    console.log(c.dim(`Skipped ${skipped.size} already synced package(s)`))
  }

  if (errors.length > 0) {
    if (!silent) {
      console.log(c.red(`\n${errors.length} package(s) failed to sync:`))

      for (const { package: pkg, error } of errors) {
        console.log(c.red(`  - ${pkg}: ${error.message}`))
      }
    }

    throw new AggregateError(
      errors.map(item => item.error),
      `Failed to sync ${errors.length} package(s)`,
    )
  }

  return []
}

/**
 * Get valid package names from all package.json files
 *
 * @param options - detect options {@link DetectOptions}
 * @returns a promise resolves valid package names
 */
export async function getValidPackageNames(
  options: DetectOptions = {},
): Promise<string[]> {
  return [...(await detectPackages(options)).keys()]
}

/**
 * Auto detect and sync npm packages release to a mirror site
 * @param options - detect options {@link DetectOptions} and sync options {@link SyncOptions }
 *
 * @example
 *
 * ```ts
 * import { syncNpmPackagesAuto } from 'sync-npm-packages'
 *
 * await syncNpmPackagesAuto({ target: 'npmmirror' })
 * ```
 */
export async function syncNpmPackagesAuto(
  options: DetectOptions & SyncOptions,
) {
  assertSyncTarget(options.target)

  const packages = await detectPackages(options)

  await syncPackages(packages, options)
}
