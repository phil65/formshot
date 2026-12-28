/** Everything a page gets to load. It is answered inside the browser's own protocol: no port is open, and nothing else is let through. */
import { statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { BrowserContext, Route } from 'playwright-core'
import type { Bundle } from './bundle.js'
import { messageOf } from './shot-error.js'
import { stampOf } from './stamp.js'

/** `localhost` counts as safe for a browser, so all of its functions are there. */
export const ORIGIN = 'http://localhost'
/** Asks for a file by the name the input has for it: `/-/file?name=../logo.svg`. */
export const FILE = '/-/file'
const LARGEST = 100_000_000

const html = (start: string) =>
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style><body><script type="module" src="${start}"></script>`

export class PageFiles {
  /** What was read from the folder, also what was not there. */
  readonly read = new Map<string, string>()
  /** Addresses it was not let to. */
  readonly refused = new Set<string>()

  constructor(
    private readonly bundle: Bundle,
    private readonly folder: string,
  ) {}

  async serve(context: BrowserContext): Promise<void> {
    await context.route('**/*', (route) => this.#answer(route).catch(() => {}))
    await context.routeWebSocket('**/*', async (socket) => {
      this.refused.add(socket.url())
      await socket.close()
    })
  }

  async #answer(route: Route): Promise<void> {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) {
      this.refused.add(url.href.slice(0, 200))
      return route.abort('blockedbyclient')
    }
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html(this.bundle.start) })
    const own = this.bundle.files.get(url.pathname)
    if (own) return route.fulfill({ contentType: own.type, body: Buffer.from(own.body) })
    const asked = url.pathname === FILE
    const name = asked ? url.searchParams.get('name') : decodeURIComponent(url.pathname.slice(1))
    return this.#file(route, name ?? '', asked)
  }

  async #file(route: Route, name: string, asked: boolean): Promise<void> {
    const path = resolve(this.folder, name)
    this.read.set(path, stampOf(path))
    const found = statSync(path, { throwIfNoEntry: false })
    // To a page that asks for a file by its name it is an answer that there is none; elsewhere the browser writes an error.
    if (!found) return route.fulfill({ status: asked ? 204 : 404, body: '' })
    try {
      if (!found.isFile()) throw new Error('it is no file')
      if (found.size > LARGEST) throw new Error(`it is larger than ${LARGEST / 1e6} MB`)
      return await route.fulfill({ contentType: Bun.file(path).type, body: await readFile(path) })
    } catch (error) {
      return route.fulfill({ status: 500, body: messageOf(error) })
    }
  }
}
