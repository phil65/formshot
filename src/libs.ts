/** Which formhouse, formfolk and three a page gets. */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { BunPlugin } from 'bun'
import { ROOT } from './root.js'
import { ShotError } from './shot-error.js'

const LIBS = /^(formhouse|formfolk|formmotion|three)(\/|$)/

export interface Lib {
  name: string
  folder: string
  version: string
}

interface Package {
  name?: string
  version?: string
  exports?: Record<string, string | { import?: string }>
}

function packageIn(folder: string): Package | undefined {
  try {
    return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  } catch {
    return undefined
  }
}

/** The package `name` as code in `from` would find it, or `from` is in it. Bun itself would also look into its cache. */
export function findLib(name: string, from: string): Lib | undefined {
  for (let folder = from; ; folder = dirname(folder)) {
    for (const place of [folder, join(folder, 'node_modules', name)]) {
      const found = packageIn(place)
      // A linked package is where its link leads.
      if (found?.name === name) return { name, folder: realpathSync(place), version: found.version ?? '?' }
    }
    if (folder === dirname(folder)) return undefined
  }
}

/**
 * A checkout has what `dist/view/index.js` was built from beside it, a package from npm doesn't. The sources are taken then: nobody
 * has to build after each change, and nobody looks at what was there before it.
 */
function sourceOf(specifier: string, { name, folder }: Lib): string | undefined {
  if (!existsSync(join(folder, 'src')) || folder.includes('/node_modules/')) return undefined
  const { exports } = packageIn(folder) ?? {}
  const entry = exports?.[`.${specifier.slice(name.length)}`]
  const built = typeof entry === 'string' ? entry : entry?.import
  const file = built && /^\.\/dist\/(.+)\.m?js$/.exec(built)
  const source = file && join(folder, 'src', `${file[1]}.ts`)
  return source && existsSync(source) ? source : undefined
}

/** The file of `formhouse/view` in the package that was found. */
function fileOf(specifier: string, lib: Lib): string {
  const { name, folder, version } = lib
  const source = sourceOf(specifier, lib)
  if (source) return source
  try {
    const file = Bun.resolveSync(specifier, `${folder}/`)
    // Without the build Bun may take the package from its cache, in some other version.
    if (existsSync(file) && !relative(folder, file).startsWith('..')) return file
  } catch {
    // Said below, with what to do.
  }
  throw new ShotError(
    `${name} ${version} in ${folder} has no "${specifier}": a checkout has to be built first (\`bun run build\` there), and an older version may not have it yet.`,
  )
}

/** Finds the libraries for one bundle; `used` has those it needed. */
export class Libs {
  readonly used = new Map<string, Lib>()
  /** Why one was not found: Bun says it once for every import, and as a mistake of the entry. */
  problem: ShotError | undefined

  /** `lib`: the folder to take them from. `own`: the entry is formshot's, not somebody's with libraries beside it. */
  constructor(
    private readonly lib: string | undefined,
    private readonly own: boolean,
  ) {}

  find(specifier: string, importer: string): string {
    const name = specifier.split('/')[0]!
    // One copy of each, whoever imports it: two of three.js in one page don't know each other's classes.
    let lib = this.used.get(name)
    if (!lib) {
      lib = this.#place(name, importer)
      this.used.set(name, lib)
    }
    return fileOf(specifier, lib)
  }

  #place(name: string, importer: string): Lib {
    const from = this.lib ?? (this.own ? ROOT : dirname(importer))
    const found = findLib(name, from)
    if (found) return found
    if (name === 'formmotion')
      throw new ShotError(
        `formmotion does not come with formshot${this.lib ? `, and there is none in ${this.lib}` : ''}: write the SVG or the page with it first (\`formmotion x.draw.yaml\`, \`formmotion x.clip.js\`) and give that, or name a folder that has it, like a checkout that is built (--lib FOLDER, lib).`,
      )
    if (this.lib && name !== 'three')
      throw new ShotError(
        `There is no ${name} in ${this.lib}: run \`bun add ${name} three\` there, or leave \`lib\` out.`,
      )
    const ours = findLib(name, ROOT)
    if (!ours)
      throw new ShotError(`formshot is not installed whole: ${name} is missing. Run \`bun install\` in ${ROOT}.`)
    return ours
  }

  plugin(): BunPlugin {
    return {
      name: 'libs',
      setup: (build) => {
        build.onResolve({ filter: LIBS }, ({ path, importer }) => {
          try {
            return { path: this.find(path, importer) }
          } catch (error) {
            if (error instanceof ShotError) this.problem ??= error
            throw error
          }
        })
      },
    }
  }

  /** By name: the version, and the folder of one that isn't formshot's own. */
  versions(): Record<string, string> {
    return Object.fromEntries(
      [...this.used.values()].map(({ name, folder, version }) => [
        name,
        findLib(name, ROOT)?.folder === folder ? version : `${version} (${folder})`,
      ]),
    )
  }
}
