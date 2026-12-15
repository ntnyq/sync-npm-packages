import type { PackageJson, SyncOptions } from './types'

/**
 * Check if given package json object is valid
 *
 * @param packageJson - package json object
 * @returns true if is a valid package json, false otherwise
 */
export function isValidPublicPackage(
  packageJson: unknown,
): packageJson is Pick<PackageJson, 'name' | 'version'> {
  return (
    typeof packageJson === 'object' &&
    packageJson !== null &&
    !('private' in packageJson && packageJson.private) &&
    'name' in packageJson &&
    typeof packageJson.name === 'string' &&
    packageJson.name.trim().length > 0 &&
    'version' in packageJson &&
    typeof packageJson.version === 'string' &&
    packageJson.version.trim().length > 0
  )
}

/**
 * Target names accepted by {@link assertSyncTarget}.
 */
export const SUPPORTED_TARGETS: string[] = ['npmmirror', 'custom']

/**
 * Assert given target is a valid sync target
 *
 * @param target - target site
 */
export function assertSyncTarget(
  target?: string,
): asserts target is SyncOptions['target'] {
  if (!target || !SUPPORTED_TARGETS.includes(target)) {
    throw new Error(
      `Required option target to be one of ${SUPPORTED_TARGETS.join(', ')}`,
    )
  }
}
