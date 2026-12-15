import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncOptions } from '../src/types'

const request = vi.hoisted(() =>
  vi.fn<(name: string, options: SyncOptions) => Promise<void>>(),
)

vi.mock(import('../src/transport'), async importOriginal => ({
  ...(await importOriginal()),
  syncPackageToRegistry: request,
}))

async function run(...args: string[]) {
  process.argv = [process.execPath, 'bin.mjs', ...args]
  await import('../src/cli')
}

describe('CLI', () => {
  let cwd: string
  const originalArgs = process.argv
  const originalCode = process.exitCode

  beforeEach(async () => {
    vi.resetModules()
    cwd = await mkdtemp(join(tmpdir(), 'sync-cli-'))
    vi.spyOn(process, 'cwd').mockReturnValue(cwd)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    request.mockResolvedValue(undefined)
    process.exitCode = 0
  })

  afterEach(async () => {
    process.argv = originalArgs
    process.exitCode = originalCode
    vi.restoreAllMocks()
    request.mockReset()
    await rm(cwd, { recursive: true, force: true })
  })

  it('keeps file options unless explicitly overridden', async () => {
    const config = {
      target: 'npmmirror',
      cwd,
      defaultIgnore: false,
      retry: 0,
      retryDelay: 42,
      timeout: 5000,
      concurrency: 2,
      silent: true,
    }

    await mkdir(join(cwd, 'docs'))
    await writeFile(
      join(cwd, 'docs/package.json'),
      '{"name":"example","version":"1.0.0"}',
    )
    await writeFile(join(cwd, '.syncrc.json'), JSON.stringify(config))
    await run('--concurrency', '1')
    expect(process.exitCode).toBe(0)
    expect(request).toHaveBeenCalledExactlyOnceWith(
      'example',
      expect.objectContaining({ ...config, concurrency: 1 }),
    )
  })

  it('accepts the documented custom target and repeated include flags', async () => {
    await run(
      '--target',
      'custom',
      '--registry',
      'registry.example.com:8443',
      '--sync-method',
      'POST',
      '--sync-path-template',
      '/sync/{packageName}',
      '--include',
      'a',
      '--include',
      'b',
      '--silent',
    )
    expect(process.exitCode).toBe(0)
    expect(request).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({
        registry: 'registry.example.com:8443',
        syncMethod: 'POST',
        syncPathTemplate: '/sync/{packageName}',
      }),
    )
  })

  it('preserves numeric-looking names in repeated flags and exclusions', async () => {
    await run(
      '--target',
      'npmmirror',
      '--include',
      '00123',
      '--include=1e2',
      '--exclude',
      '1e2',
      '--silent',
    )
    expect(process.exitCode).toBe(0)
    expect(request).toHaveBeenCalledExactlyOnceWith('00123', expect.anything())
  })

  it('fails when the specified workspace is missing', async () => {
    await run('--target', 'npmmirror', '--cwd', join(cwd, 'missing'), '--dry')
    expect(process.exitCode).toBe(1)
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('missing'),
    )
    expect(request).not.toHaveBeenCalled()
  })

  it('previews packages with the explicit ignore setting without syncing', async () => {
    await mkdir(join(cwd, 'tests'))
    await writeFile(
      join(cwd, 'tests/package.json'),
      '{"name":"example","version":"1.0.0"}',
    )
    await run('--target', 'npmmirror', '--no-default-ignore', '--dry')
    expect(process.exitCode).toBe(0)
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('example'))
    expect(request).not.toHaveBeenCalled()
  })

  it.each([
    ['--retry', 'invalid'],
    ['--retry'],
    ['--include', '--include', 'foo'],
    ['--sync-method', 'DELETE'],
    ['--target', 'custom'],
    ['--registry', 'http://registry.example.com'],
    ['--unknown'],
  ])(
    'rejects invalid CLI args %s even in a silent dry run',
    async (...args) => {
      const flags =
        args[0] === '--target' ? args : ['--target', 'npmmirror', ...args]

      await run('--silent', '--dry', '--include', 'pkg', ...flags)
      expect(process.exitCode).toBe(1)
      expect(console.error).not.toHaveBeenCalled()
      expect(console.log).not.toHaveBeenCalled()
      expect(request).not.toHaveBeenCalled()
    },
  )
})
