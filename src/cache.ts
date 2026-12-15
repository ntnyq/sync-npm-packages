import { hash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import c from 'tinyrainbow'
import type { SyncOptions } from './types'

/**
 * Each package has its own file so concurrent runs can update different
 * packages without overwriting each other's results.
 */
export function createSyncCache(options: SyncOptions) {
  const {
    cacheDir = '.sync-cache',
    target,
    registry,
    syncMethod,
    syncPathTemplate,
    silent,
  } = options

  function cachePath(name: string) {
    const key = JSON.stringify([
      target,
      registry,
      syncMethod ?? 'PUT',
      target === 'custom' ? syncPathTemplate : undefined,
      name,
    ])

    return join(cacheDir, `${hash('sha256', key)}.json`)
  }

  return {
    async has(name: string, version?: string) {
      try {
        const content = await readFile(cachePath(name), 'utf8')

        return content === JSON.stringify({ name, version })
      } catch {
        return false
      }
    },
    async save(name: string, version?: string) {
      const path = cachePath(name)
      const temp = `${path}.${randomUUID()}.tmp`

      try {
        await mkdir(cacheDir, { recursive: true })
        await writeFile(temp, JSON.stringify({ name, version }))
        await rename(temp, path)
      } catch (error) {
        await rm(temp, { force: true }).catch(() => {})

        if (!silent && error instanceof Error) {
          console.warn(
            c.yellow(`Warning: Failed to save sync cache: ${error.message}`),
          )
        }
      }
    },
  }
}
