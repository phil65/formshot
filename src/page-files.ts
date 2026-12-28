/**
 * Everything a page gets to load. It is answered inside the browser's own protocol, so no port is open. Files come from one
 * folder, the root of the job, and nothing else is let through.
 */
import { realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { BrowserContext, Route } from 'playwright-core'
import { type Bundle, FILM, filmScript } from './bundle.js'
import { isIn } from './root-of.js'
import { messageOf } from './shot-error.js'
import { stampOf } from './stamp.js'

/** `localhost` counts as safe for a browser, so all of its functions are there. */
export const ORIGIN = 'http://localhost'
/** Asks for a file by the name the input has for it: `/-/file?name=../logo.svg`. */
export const FILE = '/-/file'
const LARGEST = 100_000_000

const html = (start: string) =>
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style><body><script type="module" src="${start}"></script>`

/** What the job says about files, as far as a page has to do with it. */
export interface Place {
  /** What names are relative to. */
  folder: string
  /** Nothing outside is read; the caller sets it, a page can't. A real path. */
  root: string
}

export class PageFiles {
  /** What was read from the folder, also what was not there. */
  readonly read = new Map<string, string>()
  /** What it was not let to, with what to do about it. */
  readonly refused = new Set<string>()

  constructor(
    private readonly bundle: Bundle,
    private readonly place: Place,
  ) {}

  async serve(context: BrowserContext): Promise<void> {
    // Without an answer the page would wait for it until its time is up.
    await context.route('**/*', (route) => this.#answer(route).catch(() => route.abort().catch(() => {})))
    await context.routeWebSocket('**/*', async (socket) => {
      this.#noNetwork(socket.url())
      await socket.close()
    })
  }

  #noNetwork(url: string): void {
    this.refused.add(
      `${url.slice(0, 200)} (a page has no network here: put the file beside it and load it by its name)`,
    )
  }

  async #answer(route: Route): Promise<void> {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) {
      this.#noNetwork(url.href)
      return route.abort('blockedbyclient')
    }
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html(this.bundle.start) })
    const own = this.bundle.files.get(url.pathname)
    if (own) return route.fulfill({ contentType: own.type, body: Buffer.from(own.body) })
    if (url.pathname === FILM)
      return route.fulfill({ contentType: 'text/javascript', body: Buffer.from(await filmScript()) })
    if (url.pathname === FILE) return this.#file(route, url.searchParams.get('name') ?? '', true)
    let name: string
    try {
      name = decodeURIComponent(url.pathname.slice(1))
    } catch {
      return route.fulfill({ status: 400, body: `${url.pathname} is no address: write % as %25` })
    }
    return this.#file(route, name, false)
  }

  /** `asked`: by its name, by a page that takes "there is none" as an answer. */
  async #file(route: Route, name: string, asked: boolean): Promise<void> {
    const path = resolve(this.place.folder, name)
    if (!isIn(this.place.root, path)) return this.#outside(route, name)
    this.read.set(path, stampOf(path))
    const found = statSync(path, { throwIfNoEntry: false })
    // Elsewhere the browser writes an error.
    if (!found) return route.fulfill({ status: asked ? 204 : 404, body: '' })
    try {
      // A link in the folder may lead out of it.
      const real = realpathSync(path)
      if (!isIn(this.place.root, real)) return await this.#outside(route, name)
      if (!found.isFile()) throw new Error('it is no file')
      if (found.size > LARGEST) throw new Error(`it is larger than ${LARGEST / 1e6} MB`)
      return await route.fulfill({ contentType: Bun.file(path).type, body: await readFile(real) })
    } catch (error) {
      return route.fulfill({ status: 500, body: messageOf(error) })
    }
  }

  #outside(route: Route, name: string): Promise<void> {
    const text = `"${name.slice(0, 200)}" is outside ${this.place.root}, and nothing outside is read: if it is meant, name a folder that has both as root (--root FOLDER)`
    this.refused.add(text)
    return route.fulfill({ status: 403, body: text })
  }
}
