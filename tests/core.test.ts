import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getValidPackageNames,
  syncNpmPackages,
  syncNpmPackagesAuto,
  syncPackages,
} from '../src/core'
import * as transport from '../src/transport'
import {
  buildCustomSyncRequestPath,
  buildSyncRequestPath,
  normalizeRegistryHost,
  resolveSyncRequest,
} from '../src/transport'
import type { PackageJson, SyncOptions } from '../src/types'

type AfterSync = NonNullable<SyncOptions['afterSync']>

describe('core', () => {
  let testDir: string

  beforeEach(async () => {
    testDir = await mkdtemp(join(tmpdir(), 'sync-npm-'))
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(testDir, { recursive: true, force: true })
  })

  describe(getValidPackageNames, () => {
    it('keeps caller-owned ignore patterns unchanged', async () => {
      const ignore = ['**/custom/**']

      await getValidPackageNames({ cwd: testDir, ignore })
      expect(ignore).toStrictEqual(['**/custom/**'])
    })

    it.each([
      ['{', []],
      ['{"name":123,"version":"1"}', []],
      ['{"name":"  ","version":"1"}', []],
      ['{"name":"pkg","version":1}', []],
      ['{"name":"pkg","version":"1","optionalDependencies":"abc"}', ['pkg']],
    ] as const)(
      'handles malformed manifest %s in silent mode',
      async (content, expected) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        await writeFile(join(testDir, 'package.json'), content)
        expect(
          await getValidPackageNames({
            cwd: testDir,
            silent: true,
            withOptional: true,
          }),
        ).toStrictEqual(expected)
        expect(warn).not.toHaveBeenCalled()
      },
    )

    it('should detect valid public packages', async () => {
      const pkg1: PackageJson = {
        name: 'test-package-1',
        version: '1.0.0',
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg1))

      const packages = await getValidPackageNames({ cwd: testDir })

      expect(packages).toContain('test-package-1')
    })

    it('should ignore private packages', async () => {
      const pkg: PackageJson = {
        name: 'private-package',
        version: '1.0.0',
        private: true,
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg))

      const packages = await getValidPackageNames({ cwd: testDir })

      expect(packages).not.toContain('private-package')
    })

    it('should ignore packages without name', async () => {
      // @ts-expect-error no name
      const pkg: PackageJson = {
        version: '1.0.0',
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg))

      const packages = await getValidPackageNames({ cwd: testDir })

      expect(packages).toHaveLength(0)
    })

    it('should ignore packages without version', async () => {
      // @ts-expect-error no version
      const pkg: PackageJson = {
        name: 'test-package',
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg))

      const packages = await getValidPackageNames({ cwd: testDir })

      expect(packages).toHaveLength(0)
    })

    it('should detect multiple packages', async () => {
      const pkg1: PackageJson = {
        name: 'test-package-1',
        version: '1.0.0',
      }
      const pkg2: PackageJson = {
        name: 'test-package-2',
        version: '2.0.0',
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg1))
      await mkdir(join(testDir, 'packages', 'pkg2'), { recursive: true })
      await writeFile(
        join(testDir, 'packages', 'pkg2', 'package.json'),
        JSON.stringify(pkg2),
      )

      const packages = await getValidPackageNames({ cwd: testDir })

      expect(packages).toContain('test-package-1')
      expect(packages).toContain('test-package-2')
      expect(packages).toHaveLength(2)
    })

    it('should include additional packages from include option', async () => {
      const packages = await getValidPackageNames({
        cwd: testDir,
        include: ['extra-package-1', 'extra-package-2'],
      })

      expect(packages).toContain('extra-package-1')
      expect(packages).toContain('extra-package-2')
    })

    it('should exclude packages from exclude option', async () => {
      const pkg: PackageJson = {
        name: 'test-package',
        version: '1.0.0',
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg))

      const packages = await getValidPackageNames({
        cwd: testDir,
        exclude: ['test-package'],
      })

      expect(packages).not.toContain('test-package')
    })

    it('should respect ignore patterns', async () => {
      const pkg: PackageJson = {
        name: 'test-package',
        version: '1.0.0',
      }

      await mkdir(join(testDir, 'docs'), { recursive: true })
      await writeFile(
        join(testDir, 'docs', 'package.json'),
        JSON.stringify(pkg),
      )

      const packages = await getValidPackageNames({ cwd: testDir })

      expect(packages).not.toContain('test-package')
    })

    it('should include optionalDependencies when withOptional is true', async () => {
      const pkg: PackageJson = {
        name: 'test-package',
        version: '1.0.0',
        optionalDependencies: {
          'optional-dep-1': '^1.0.0',
          'optional-dep-2': '^2.0.0',
        },
      }

      await writeFile(join(testDir, 'package.json'), JSON.stringify(pkg))

      const packages = await getValidPackageNames({
        cwd: testDir,
        withOptional: true,
      })

      expect(packages).toContain('test-package')
      expect(packages).toContain('optional-dep-1')
      expect(packages).toContain('optional-dep-2')
    })

    it('should deduplicate package names', async () => {
      const packages = await getValidPackageNames({
        cwd: testDir,
        include: ['pkg-a', 'pkg-b', 'pkg-a', 'pkg-b'],
      })

      expect(packages).toStrictEqual(['pkg-a', 'pkg-b'])
    })

    it('should work with custom ignore patterns', async () => {
      const pkg: PackageJson = {
        name: 'test-package',
        version: '1.0.0',
      }

      await mkdir(join(testDir, 'custom'), { recursive: true })
      await writeFile(
        join(testDir, 'custom', 'package.json'),
        JSON.stringify(pkg),
      )

      const packages = await getValidPackageNames({
        cwd: testDir,
        ignore: ['**/custom/**'],
      })

      expect(packages).not.toContain('test-package')
    })

    it('should disable default ignore when defaultIgnore is false', async () => {
      const pkg: PackageJson = {
        name: 'test-package',
        version: '1.0.0',
      }

      await mkdir(join(testDir, 'docs'), { recursive: true })
      await writeFile(
        join(testDir, 'docs', 'package.json'),
        JSON.stringify(pkg),
      )

      const packages = await getValidPackageNames({
        cwd: testDir,
        defaultIgnore: false,
      })

      expect(packages).toContain('test-package')
    })
  })

  describe(syncNpmPackages, () => {
    it.each([
      { retry: -1 },
      { retry: 0.5 },
      { retry: Number.NaN },
      { retryDelay: -1 },
      { concurrency: 0 },
      { concurrency: Infinity },
      { timeout: 0 },
      { timeout: 2 ** 31 },
    ])('rejects invalid limits %o before starting work', async limits => {
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockResolvedValue(undefined)

      await expect(
        syncNpmPackages('pkg', {
          target: 'npmmirror',
          silent: true,
          ...limits,
        }),
      ).rejects.toThrow(Object.keys(limits)[0])
      expect(request).not.toHaveBeenCalled()
    })

    it('bounds concurrency and finishes remaining packages after an error', async () => {
      let active = 0
      let peak = 0
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockImplementation(async pkg => {
          active++
          peak = Math.max(active, peak)
          await new Promise(resolve => setImmediate(resolve))
          active--

          if (pkg === 'b') {
            throw new Error('failed')
          }
        })

      await expect(
        syncNpmPackages(['a', 'b', 'c', 'b', 'd'], {
          target: 'npmmirror',
          concurrency: 2,
          retry: 0,
          silent: true,
        }),
      ).rejects.toThrow('Failed to sync 1 package(s)')
      expect(request).toHaveBeenCalledTimes(4)
      expect(peak).toBe(2)
      expect(active).toBe(0)
    })

    it('isolates cached results by endpoint and detected version', async () => {
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockResolvedValue(undefined)
      const options = {
        target: 'npmmirror',
        cwd: testDir,
        cacheDir: testDir,
        cache: true,
        silent: true,
      } as const
      const manifest = join(testDir, 'package.json')

      await writeFile(manifest, '{"name":"pkg","version":"1.0.0"}')
      await syncNpmPackagesAuto(options)
      await syncNpmPackagesAuto(options)
      expect(request).toHaveBeenCalledTimes(1)

      await writeFile(manifest, '{"name":"pkg","version":"1.0.1"}')
      await syncNpmPackagesAuto(options)
      await syncNpmPackagesAuto({
        ...options,
        registry: 'registry.example.com',
      })
      await syncNpmPackagesAuto({
        ...options,
        registry: 'https://REGISTRY.example.com:443/',
      })
      await syncNpmPackagesAuto({ ...options, syncMethod: 'POST' })
      expect(request).toHaveBeenCalledTimes(4)
    })

    it('previews only cache misses and retries failed packages on the next run', async () => {
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockRejectedValueOnce(new Error('failed'))
        .mockResolvedValue(undefined)
      const beforeSync = vi.fn<NonNullable<SyncOptions['beforeSync']>>()
      const options = {
        target: 'npmmirror',
        cacheDir: testDir,
        cache: true,
        silent: true,
        retry: 0,
        concurrency: 1,
        beforeSync,
      } as const
      const packages = new Map([
        ['a', '1'],
        ['b', '1'],
      ])

      await expect(syncPackages(packages, options)).rejects.toThrow(
        'Failed to sync 1 package(s)',
      )
      await expect(
        syncPackages(packages, { ...options, dry: true }),
      ).resolves.toStrictEqual(['a'])
      expect(beforeSync).toHaveBeenCalledTimes(2)
      expect(request).toHaveBeenCalledTimes(2)

      await syncPackages(packages, options)
      expect(request).toHaveBeenCalledTimes(3)
      expect(request).toHaveBeenLastCalledWith('a', expect.anything())
    })

    it('keeps successful results when a silent cache write fails', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const cacheDir = join(testDir, 'file')

      await writeFile(cacheDir, '')
      vi.spyOn(transport, 'syncPackageToRegistry').mockResolvedValue(undefined)
      await syncNpmPackages('pkg', {
        target: 'npmmirror',
        silent: true,
        cache: true,
        cacheDir,
      })
      expect(warn).not.toHaveBeenCalled()
    })

    it('should keep a successful sync when afterSync throws', async () => {
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockResolvedValue(undefined)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const afterSync = vi.fn<AfterSync>(() => {
        throw new Error('hook failed')
      })

      await expect(
        syncNpmPackages('test-package', {
          target: 'npmmirror',
          retry: 2,
          retryDelay: 0,
          silent: true,
          afterSync,
        }),
      ).resolves.toBeUndefined()

      expect(request).toHaveBeenCalledTimes(1)
      expect(afterSync).toHaveBeenCalledExactlyOnceWith('test-package')
      expect(warn).not.toHaveBeenCalled()
    })

    it('should retry a failed request and cache success even if afterSync rejects', async () => {
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockRejectedValueOnce(new Error('temporary failure'))
        .mockResolvedValue(undefined)
      const beforeSync = vi.fn<NonNullable<SyncOptions['beforeSync']>>()
      const afterSync = vi
        .fn<AfterSync>()
        .mockRejectedValue(new Error('hook failed'))
      const options = {
        target: 'npmmirror' as const,
        retry: 2,
        retryDelay: 0,
        silent: true,
        cache: true,
        cacheDir: testDir,
        beforeSync,
        afterSync,
      }

      await syncNpmPackages('test-package', options)
      await syncNpmPackages('test-package', options)

      expect(request).toHaveBeenCalledTimes(2)
      expect(beforeSync).toHaveBeenCalledExactlyOnceWith('test-package')
      expect(afterSync).toHaveBeenCalledExactlyOnceWith('test-package')
    })

    it('should preserve the final request error if afterSync rejects', async () => {
      const requestError = new Error('registry unavailable')
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockRejectedValue(requestError)
      const afterSync = vi
        .fn<AfterSync>()
        .mockRejectedValue(new Error('hook failed'))
      const log = vi.spyOn(console, 'log').mockImplementation(() => {})
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await expect(
        syncNpmPackages('test-package', {
          target: 'npmmirror',
          retry: 2,
          retryDelay: 0,
          verbose: true,
          afterSync,
        }),
      ).rejects.toThrow('Failed to sync 1 package(s)')

      expect(request).toHaveBeenCalledTimes(3)
      expect(afterSync).toHaveBeenCalledExactlyOnceWith(
        'test-package',
        requestError,
      )
      expect(log).toHaveBeenLastCalledWith(
        expect.stringContaining('test-package: registry unavailable'),
      )
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(
          'afterSync failed for test-package: hook failed',
        ),
      )
    })

    it('should skip the request when beforeSync throws', async () => {
      const request = vi
        .spyOn(transport, 'syncPackageToRegistry')
        .mockResolvedValue(undefined)
      const validationError = new Error('validation failed')
      const afterSync = vi.fn<AfterSync>()

      await expect(
        syncNpmPackages('test-package', {
          target: 'npmmirror',
          silent: true,
          beforeSync() {
            throw validationError
          },
          afterSync,
        }),
      ).rejects.toThrow('Failed to sync 1 package(s)')

      expect(request).not.toHaveBeenCalled()
      expect(afterSync).toHaveBeenCalledExactlyOnceWith(
        'test-package',
        validationError,
      )
    })

    it('should throw error for invalid target', async () => {
      await expect(
        syncNpmPackages('test-package', { target: 'invalid' as any }),
      ).rejects.toThrow('Required option target to be one of npmmirror')
    })

    it('should resolve with undefined for empty input', async () => {
      await expect(
        syncNpmPackages([], { target: 'npmmirror' }),
      ).resolves.toBeUndefined()
    })

    it('should fail sync when registry config is invalid', async () => {
      await expect(
        syncNpmPackages('test-package', {
          target: 'npmmirror',
          registry: 'http://registry.example.com',
          retry: 0,
          silent: true,
        }),
      ).rejects.toThrow('Failed to sync 1 package(s)')
    })

    it('should fail sync when registry host is private', async () => {
      await expect(
        syncNpmPackages('test-package', {
          target: 'npmmirror',
          registry: '127.0.0.1',
          retry: 0,
          silent: true,
        }),
      ).rejects.toThrow('Failed to sync 1 package(s)')
    })

    it('should fail sync when custom target misses path template', async () => {
      await expect(
        syncNpmPackages('test-package', {
          target: 'custom',
          registry: 'registry.example.com',
          retry: 0,
          silent: true,
        }),
      ).rejects.toThrow('Failed to sync 1 package(s)')
    })

    it('should reject regardless of silent mode', async () => {
      const base = {
        target: 'npmmirror' as const,
        registry: 'http://registry.example.com',
        retry: 0,
      }

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
      const writeSpy = vi.spyOn(process.stdout, 'write').mockReturnValue(true)

      try {
        await expect(
          syncNpmPackages('test-package', {
            ...base,
            silent: false,
          }),
        ).rejects.toThrow('Failed to sync 1 package(s)')

        await expect(
          syncNpmPackages('test-package', {
            ...base,
            silent: true,
          }),
        ).rejects.toThrow('Failed to sync 1 package(s)')
      } finally {
        writeSpy.mockRestore()
        logSpy.mockRestore()
      }
    })
  })

  describe('transport helpers', () => {
    it('should encode scoped package names in request path', () => {
      expect(buildSyncRequestPath('@scope/pkg')).toBe(
        '/-/package/%40scope%2Fpkg/syncs',
      )
    })

    it('should accept host-only registry input', () => {
      expect(normalizeRegistryHost('registry.example.com')).toBe(
        'registry.example.com',
      )
    })

    it('should accept https URL registry input', () => {
      expect(normalizeRegistryHost('https://registry.example.com')).toBe(
        'registry.example.com',
      )
    })

    it('should reject non-https registry URLs', () => {
      expect(() =>
        normalizeRegistryHost('http://registry.example.com'),
      ).toThrow('Registry must use https protocol')
    })

    it('should reject private registry hosts', () => {
      expect(() => normalizeRegistryHost('127.0.0.1')).toThrow(
        'Registry host must be a public host',
      )
    })

    it('should build custom sync request path from template', () => {
      expect(
        buildCustomSyncRequestPath('@scope/pkg', '/sync/{packageName}'),
      ).toBe('/sync/%40scope%2Fpkg')
    })

    it('should reject custom template without placeholder', () => {
      expect(() => buildCustomSyncRequestPath('pkg', '/sync/pkg')).toThrow(
        'syncPathTemplate must include {packageName} placeholder',
      )
    })

    it('should resolve request for npmmirror target', () => {
      expect(
        resolveSyncRequest('@scope/pkg', {
          target: 'npmmirror',
        }),
      ).toStrictEqual({
        method: 'PUT',
        path: '/-/package/%40scope%2Fpkg/syncs',
      })
    })

    it('should resolve request for custom target', () => {
      expect(
        resolveSyncRequest('@scope/pkg', {
          target: 'custom',
          syncMethod: 'POST',
          syncPathTemplate: '/api/sync/{packageName}',
        }),
      ).toStrictEqual({
        method: 'POST',
        path: '/api/sync/%40scope%2Fpkg',
      })
    })
  })
})
