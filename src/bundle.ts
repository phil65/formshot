/** A page entry with all it imports, as the files a browser loads. Kept until one of its sources changes. */
import { basename, join, resolve } from 'node:path'
import { Libs } from './libs.js'
import { PAGES } from './root.js'
import { messageOf, ShotError } from './shot-error.js'
import { stampOf, type Stamps, unchanged } from './stamp.js'

export interface Bundle {
  /** Of everything that is in it: the libraries, too. */
  hash: string
  /** By their address on the page. */
  files: ReadonlyMap<string, { body: Uint8Array<ArrayBuffer>; type: string }>
  /** The address of the script to begin with. */
  start: string
  libs: Record<string, string>
  sources: Stamps
}

/** Where the page finds the files of its bundle. */
const ADDRESS = '/-/bundle/'
/** What a page imports as a file beside it and not as code. */
const ASSETS = ['.bin', '.glb', '.gltf', '.hdr', '.exr', '.ktx2', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.woff2']
const MOST = 16

export async function bundle({ entry, own, lib }: Source): Promise<Bundle> {
  const libs = new Libs(lib, own)
  // Names of its own for everything: those of the caller may have letters that mean something in an address.
  const start = join(PAGES, 'start.ts')
  // The entry comes second and on its own: what it throws at its beginning is then an answer, too.
  const text = `import { begin } from './runtime.ts'\nbegin(() => import(${JSON.stringify(entry)}))`
  const built = await Bun.build({
    entrypoints: [start],
    files: { [start]: text },
    target: 'browser',
    publicPath: ADDRESS,
    naming: { entry: 'start.[ext]', chunk: '[hash].[ext]', asset: '[hash].[ext]' },
    loader: Object.fromEntries(ASSETS.map((ending) => [ending, 'file' as const])),
    metafile: true,
    throw: false,
    plugins: [libs.plugin()],
  }).catch((error: unknown) => {
    throw libs.problem ?? new ShotError(`${entry} can't be bundled: ${messageOf(error)}`)
  })
  if (libs.problem) throw libs.problem
  if (!built.success) throw new ShotError(`${entry} can't be bundled:\n${built.logs.map(line).join('\n')}`)
  const files = new Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>()
  const hash = new Bun.CryptoHasher('sha256')
  let first = ''
  for (const output of built.outputs) {
    const address = ADDRESS + basename(output.path)
    if (output.kind === 'entry-point') first = address
    const body = new Uint8Array(await output.arrayBuffer())
    files.set(address, { body, type: output.type })
    hash.update(address).update(body)
  }
  const sources = Object.keys(built.metafile?.inputs ?? {}).map((path) => resolve(path))
  return {
    hash: hash.digest('hex'),
    files,
    start: first,
    libs: libs.versions(),
    sources: new Map(sources.filter((path) => path !== start).map((path) => [path, stampOf(path)])),
  }
}

function line(log: BuildMessage | ResolveMessage): string {
  const { position, message } = log
  return `- ${message}${position ? ` (${position.file}:${position.line})` : ''}`
}

/** Where a page finds the script that makes videos. */
export const FILM = '/-/film.js'
let film: Promise<Uint8Array<ArrayBuffer>> | undefined

/** `pages/film.ts` with mediabunny, for every page the same. Bundled once in a process, when the first clip is asked for. */
export function filmScript(): Promise<Uint8Array<ArrayBuffer>> {
  film ??= (async () => {
    const built = await Bun.build({ entrypoints: [join(PAGES, 'film.ts')], target: 'browser' })
    return new Uint8Array(await built.outputs[0]!.arrayBuffer())
  })()
  film.catch(() => (film = undefined))
  return film
}

export interface Source {
  entry: string
  own: boolean
  lib?: string
}

export class Bundles {
  #kept = new Map<string, Promise<Bundle>>()

  /** `fresh`: it was bundled for this call. */
  async get(source: Source): Promise<{ bundle: Bundle; fresh: boolean }> {
    const key = JSON.stringify([source.entry, source.own, source.lib])
    const kept = await this.#kept.get(key)?.catch(() => undefined)
    if (kept && unchanged(kept.sources)) return { bundle: kept, fresh: false }
    const made = bundle(source)
    this.#kept.delete(key)
    this.#kept.set(key, made)
    made.catch(() => this.#kept.get(key) === made && this.#kept.delete(key))
    if (this.#kept.size > MOST) this.#kept.delete(this.#kept.keys().next().value!)
    return { bundle: await made, fresh: true }
  }
}
