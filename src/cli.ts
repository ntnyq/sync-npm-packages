import process from 'node:process'
import { parseArgs } from 'node:util'
import { cac } from 'cac'
import c from 'tinyrainbow'
import { name, version } from '../package.json'
import { resolveConfig } from './config'
import { syncPackages } from './core'
import { detectPackages } from './detect'
import type { OptionalOptions } from './types'
import { assertSyncTarget } from './utils'

const cli = cac(name)

cli
  .version(version)
  .option('--debug', 'Enable debug mode')
  .option('--cwd <cwd>', 'Current working directory')
  .option('--target <target>', 'The mirror site preset')
  .option('--registry <registry>', 'Public registry host or HTTPS URL')
  .option('--sync-method <syncMethod>', 'HTTP method for sync request')
  .option(
    '--sync-path-template <syncPathTemplate>',
    'Request path template for custom target, supports {packageName}',
  )
  .option('--ignore <ignore>', 'Ignore package.json pattern')
  .option('--include <include>', 'Additional packages to sync')
  .option('--exclude <exclude>', 'Exclude packages from being synced')
  .option('--with-optional', 'With optionalDependencies in package.json')
  .option('--no-default-ignore', 'Disable default ignore patterns')
  .option('--dry', 'Dry run')
  .option('--retry <retry>', 'Number of retry attempts on failure', {
    default: 3,
  })
  .option(
    '--retry-delay <retryDelay>',
    'Delay between retries in milliseconds',
    {
      default: 1000,
    },
  )
  .option('--concurrency <concurrency>', 'Maximum concurrent sync requests', {
    default: 5,
  })
  .option('--timeout <timeout>', 'Request timeout in milliseconds', {
    default: 10_000,
  })
  .option('--verbose', 'Enable verbose output')
  .option('--silent', 'Silent mode, suppress all output')
  .help(sections =>
    sections.filter(
      section =>
        !section.title ||
        section.title === 'Usage' ||
        section.title === 'Options',
    ),
  )

/**
 * CAC coerces numeric-looking values, including package names like 00123.
 * Preserve the exact spelling of filesystem paths, patterns and names.
 */
function preserveStringOptions(options: OptionalOptions) {
  const keys = ['cwd', 'include', 'exclude', 'ignore'] as const

  for (const key of keys) {
    const parsed = options[key]

    if (
      Array.isArray(parsed) &&
      parsed.some(item => typeof item === 'boolean')
    ) {
      throw new Error(`Missing value for --${key}`)
    }
  }

  if (
    !keys.some(key =>
      [options[key]].flat().some(item => typeof item === 'number'),
    )
  ) {
    return
  }

  const { values } = parseArgs({
    strict: false,
    options: {
      cwd: { type: 'string' },
      include: { type: 'string', multiple: true },
      exclude: { type: 'string', multiple: true },
      ignore: { type: 'string', multiple: true },
    },
  })

  for (const key of keys) {
    const value = values[key]

    if (value !== undefined) {
      Object.assign(options, { [key]: value })
    }
  }
}

let silent = false

cli
  .command('')
  .usage('[options]')
  .ignoreOptionDefaultValue()
  .action(async (options: OptionalOptions) => {
    preserveStringOptions(options)

    const config = await resolveConfig(options)
    const { target } = config

    silent = Boolean(config.silent)
    assertSyncTarget(target)

    if (!silent) {
      console.log(`\n${c.bold(c.magenta(name))} ${c.dim(`v${version}`)}`)
      console.log(c.dim('--------------'))
    }

    const packages = await detectPackages(config)
    const pending = await syncPackages(packages, { ...config, target })

    if (silent) {
      return
    }

    if (!packages.size) {
      console.log(c.red('No packages detected.'))
    } else if (config.dry) {
      console.log(c.yellow('\nDry run, sync is skipped.'))
      console.log(c.dim('\nDetected packages to sync:'))

      for (const pkg of pending) {
        console.log(`- ${c.cyan(c.bold(pkg))}`)
      }

      console.log()
    } else {
      console.log(c.green('\nSync successfully!'))
    }
  })

try {
  const { options } = cli.parse(process.argv, { run: false })

  silent = Boolean(options.silent)
  await cli.runMatchedCommand()
} catch (error) {
  if (!silent) {
    console.error(c.red(String(error)))
  }

  process.exitCode = 1
}
