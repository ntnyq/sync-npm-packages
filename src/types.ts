/**
 * Options for discovering public packages in a workspace.
 */
export interface DetectOptions {
  /**
   * Current working directory for glob
   *
   * @default process.cwd()
   */
  cwd?: string

  /**
   * Use built-in default ignore patterns
   *
   * @default true
   */
  defaultIgnore?: boolean

  /**
   * Exclude packages from being synced
   *
   * @default []
   */
  exclude?: string | string[]

  /**
   * Ignore package.json glob pattern
   *
   * @default []
   */
  ignore?: string | string[]

  /**
   * Additional packages to sync
   *
   * @default []
   */
  include?: string | string[]

  /**
   * With `optionalDependencies` in `package.json`
   *
   * @default false
   */
  withOptional?: boolean

  /**
   * Suppress warnings when a manifest cannot be read or parsed.
   */
  silent?: boolean
}

/**
 * Options for syncing packages to a registry.
 */
export interface SyncOptions {
  /**
   * Target mirror site to sync
   *
   * @requires
   */
  target: 'npmmirror' | 'custom'

  /**
   * Skip requests, hooks and cache writes.
   *
   * @default false
   */
  dry?: boolean

  /**
   * Enable caching of synced packages to avoid duplicate syncs
   *
   * @default false
   */
  cache?: boolean

  /**
   * Directory to store cache files
   * Only used when cache is enabled
   *
   * @default '.sync-cache'
   */
  cacheDir?: string

  /**
   * Maximum number of concurrent sync requests
   *
   * @default 5
   */
  concurrency?: number

  /**
   * Enable debug mode
   *
   * @default false
   */
  debug?: boolean

  /**
   * Custom registry host or HTTPS URL for syncing
   * When specified, overrides the default npmmirror registry
   * Host must be public and must not include path, query, or credentials
   *
   * @example 'registry.example.com'
   */
  registry?: string

  /**
   * HTTP method used for sync requests
   *
   * @default 'PUT'
   */
  syncMethod?: 'PUT' | 'POST' | 'PATCH'

  /**
   * Path template used when target is `custom`
   * Use `{packageName}` placeholder for URL-encoded package name
   *
   * @example '/-/package/{packageName}/syncs'
   */
  syncPathTemplate?: string

  /**
   * Number of retry attempts on failure
   *
   * @default 3
   */
  retry?: number

  /**
   * Delay between retries in milliseconds
   *
   * @default 1000
   */
  retryDelay?: number

  /**
   * Silent mode, suppress all output
   *
   * @default false
   */
  silent?: boolean

  /**
   * Request timeout in milliseconds
   *
   * @default 10000
   */
  timeout?: number

  /**
   * Enable verbose output
   *
   * @default false
   */
  verbose?: boolean

  /**
   * Runs once per package after success, final failure, or a beforeSync error.
   * Callback errors only produce a warning unless silent mode is enabled.
   *
   * @param packageName - Name of the package that was synced
   * @param error - Error if sync failed, undefined if successful
   * @returns Promise that resolves after completion
   *
   * @example
   * afterSync: async (pkg, error) => {
   *   if (error) {
   *     console.log(`Failed to sync ${pkg}: ${error.message}`)
   *   } else {
   *     console.log(`Successfully synced ${pkg}`)
   *   }
   * }
   */
  afterSync?: (packageName: string, error?: Error) => Promise<void> | void

  /**
   * Callback function executed before each package sync
   * Can be used for logging, validation, or custom logic
   *
   * @param packageName - Name of the package being synced
   * @returns Promise that resolves before sync proceeds, or rejects to skip sync
   *
   * @example
   * beforeSync: async (pkg) => {
   *   console.log(`About to sync ${pkg}`)
   * }
   */
  beforeSync?: (packageName: string) => Promise<void> | void
}

/**
 * options
 */
export type Options = DetectOptions & SyncOptions

/**
 * All property is optional
 */
export type OptionalOptions = Partial<Options>

/**
 * partial of package.json type
 */
export interface PackageJson {
  name: string
  version: string
  optionalDependencies?: Record<string, string>
  private?: boolean
}
