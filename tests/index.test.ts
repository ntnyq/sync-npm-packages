import { describe, expectTypeOf, expect, it } from 'vitest'
import * as syncNpmPackages from '../src/index'
import type {
  DetectOptions,
  Options,
  OptionalOptions,
  SyncOptions,
} from '../src/index'

describe('index', () => {
  it('should export syncNpmPackages function', () => {
    expect(syncNpmPackages.syncNpmPackages).toBeDefined()
    expectTypeOf(syncNpmPackages.syncNpmPackages).toBeFunction()
  })

  it('should export syncNpmPackagesAuto function', () => {
    expect(syncNpmPackages.syncNpmPackagesAuto).toBeDefined()
    expectTypeOf(syncNpmPackages.syncNpmPackagesAuto).toBeFunction()
  })

  it('should export defineConfig function', () => {
    expect(syncNpmPackages.defineConfig).toBeDefined()
    expectTypeOf(syncNpmPackages.defineConfig).toBeFunction()
  })

  it('exports only public runtime APIs', () => {
    expect(Object.keys(syncNpmPackages).toSorted()).toStrictEqual([
      'defineConfig',
      'getValidPackageNames',
      'resolveConfig',
      'syncNpmPackages',
      'syncNpmPackagesAuto',
    ])
  })

  it('exposes the options accepted by each public entry point', () => {
    expectTypeOf(syncNpmPackages.syncNpmPackages)
      .parameter(1)
      .toEqualTypeOf<SyncOptions>()
    expectTypeOf(syncNpmPackages.getValidPackageNames)
      .parameter(0)
      .toEqualTypeOf<DetectOptions | undefined>()
    expectTypeOf(syncNpmPackages.syncNpmPackagesAuto)
      .parameter(0)
      .toEqualTypeOf<Options>()
    expectTypeOf(
      syncNpmPackages.defineConfig,
    ).returns.toEqualTypeOf<OptionalOptions>()
  })
})
