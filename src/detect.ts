import { readFile, stat } from 'node:fs/promises'
import process from 'node:process'
import { toArray } from '@ntnyq/utils'
import { glob } from 'tinyglobby'
import c from 'tinyrainbow'
import type { DetectOptions } from './types'
import { isValidPublicPackage } from './utils'

const DEFAULT_IGNORE = [
  '**/.git/**',
  '**/docs/**',
  '**/tests/**',
  '**/examples/**',
  '**/fixtures/**',
  '**/playground/**',
]

const READ_BATCH_SIZE = 64

async function readManifest(file: string, silent?: boolean): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (!silent && error instanceof Error) {
      console.warn(
        c.yellow(`Warning: Failed to parse ${file}: ${error.message}`),
      )
    }

    return null
  }
}

/**
 * Keep workspace versions for cache invalidation. Explicit names and external
 * dependencies have no known published version.
 */
export async function detectPackages(options: DetectOptions) {
  const {
    cwd = process.cwd(),
    defaultIgnore = true,
    ignore = [],
    include = [],
    exclude = [],
    withOptional,
    silent,
  } = options

  if (typeof cwd !== 'string' || !(await stat(cwd)).isDirectory()) {
    throw new Error(
      `Working directory does not exist or is not a directory: ${cwd}`,
    )
  }

  for (const [key, value] of Object.entries({ ignore, include, exclude })) {
    if (toArray(value).some(item => typeof item !== 'string' || !item.trim())) {
      throw new Error(`${key} must contain non-empty strings`)
    }
  }

  const files = await glob('**/package.json', {
    cwd,
    ignore: [
      ...toArray(ignore),
      '**/node_modules/**',
      ...(defaultIgnore ? DEFAULT_IGNORE : []),
    ],
    absolute: true,
    onlyFiles: true,
  })
  const packages = new Map<string, string | undefined>()

  for (const name of toArray(include)) {
    packages.set(name, undefined)
  }

  for (let index = 0; index < files.length; index += READ_BATCH_SIZE) {
    const batch = files.slice(index, index + READ_BATCH_SIZE)
    const manifests = await Promise.all(
      batch.map(file => readManifest(file, silent)),
    )

    for (const manifest of manifests) {
      if (!isValidPublicPackage(manifest)) {
        continue
      }

      packages.set(manifest.name, manifest.version)

      if (!withOptional || !('optionalDependencies' in manifest)) {
        continue
      }

      const deps = manifest.optionalDependencies

      if (deps && typeof deps === 'object' && !Array.isArray(deps)) {
        for (const name of Object.keys(deps)) {
          if (name.trim() && !packages.has(name)) {
            packages.set(name, undefined)
          }
        }
      }
    }
  }

  for (const name of toArray(exclude)) {
    packages.delete(name)
  }

  return packages
}
