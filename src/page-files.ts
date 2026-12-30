/**
 * Everything a page gets to load. It is answered inside the browser's own protocol, so no port is open. Files come from one
 * folder, the root of the job, and nothing else is let through.
 */
import { realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { BrowserContext, Frame, Route } from 'playwright-core'
import { type Bundle, FILM, filmScript } from './bundle.js'
import { isIn } from './root-of.js'
import { messageOf } from './shot-error.js'
import { stampOf } from './stamp.js'

/** `localhost` counts as safe for a browser, so all of its functions are there. */
export const ORIGIN = 'http://localhost'
/** Asks for a file by the name the input has for it: `/-/file?name=../logo.svg`. */
export const FILE = '/-/file'
/** Asks for a picture of what the page shows: `/-/photograph?width=800&height=600`. */
export const PHOTOGRAPH = '/-/photograph'
/**
 * An empty page to put somebody's markup into: the names of files in it are relative to the folder, `../logo.svg` too, which
 * from the page's own address would lose its dots. So deep that no name climbs out of it.
 */
export const EMPTY = `/-/${'~/'.repeat(64)}`
const LARGEST = 100_000_000

const html = (start: string) =>
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style><body><script type="module" src="${start}"></script>`

const EMPTY_PAGE = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'">`

/** The name as it was written in the empty page, or in any other. */
function nameIn(path: string): string {
  const [, ups, rest] = /^\/-\/((?:~\/){1,64})(.*)$/s.exec(path) ?? []
  return ups === undefined ? path.slice(1) : '../'.repeat((EMPTY.length - 3 - ups.length) / 2) + rest
}

/** What the job says about files, as far as a page has to do with it. */
export interface Place {
  /** What names are relative to. */
  folder: string
  /** Nothing outside is read; the caller sets it, a page can't. A real path. */
  root: string
  /** What the files call the root: `/files`. */
  rootAs?: string
}

export class PageFiles {
  /** What was read from the folder, also what was not there. */
  readonly read = new Map<string, string>()
  /** What it was not let to, with what to do about it. */
  readonly refused = new Set<string>()
  /** The page as it looks now, as a PNG; undefined for a frame in it, which has no business with that. */
  photograph: (from: Frame, size: { width: number; height: number }) => Promise<Buffer> | undefined = () => undefined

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
    if (url.pathname === EMPTY) return route.fulfill({ contentType: 'text/html', body: EMPTY_PAGE })
    const own = this.bundle.files.get(url.pathname)
    if (own) return route.fulfill({ contentType: own.type, body: Buffer.from(own.body) })
    if (url.pathname === FILM)
      return route.fulfill({ contentType: 'text/javascript', body: Buffer.from(await filmScript()) })
    if (url.pathname === PHOTOGRAPH) {
      const [width, height] = ['width', 'height'].map((side) => Number(url.searchParams.get(side)))
      const right = [width, height].every((side) => Number.isInteger(side) && side! > 0 && side! <= 16_384)
      const png = right && (await this.photograph(route.request().frame(), { width: width!, height: height! }))
      return route.fulfill(png ? { contentType: 'image/png', body: png } : { status: 403, body: '' })
    }
    if (url.pathname === FILE) return this.#file(route, url.searchParams.get('name') ?? '', true)
    let name: string
    try {
      const { rootAs } = this.place
      const path = decodeURIComponent(url.pathname)
      name = rootAs && path.startsWith(`${rootAs}/`) ? path : decodeURIComponent(nameIn(url.pathname))
    } catch {
      return route.fulfill({ status: 400, body: `${url.pathname} is no address: write % as %25` })
    }
    return this.#file(route, name, false)
  }

  /** `asked`: by its name, by a page that takes "there is none" as an answer. */
  async #file(route: Route, name: string, asked: boolean): Promise<void> {
    const { folder, root, rootAs } = this.place
    const path = rootAs && name.startsWith(`${rootAs}/`) ? join(root, name.slice(rootAs.length)) : resolve(folder, name)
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
