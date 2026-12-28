/** One page with one thing built in it: it stays open for the next camera. */
import type { BrowserContext, Page } from 'playwright-core'
import type { Bundle } from './bundle.js'
import type { Opened } from './browser.js'
import type { Look } from './contract.js'
import { ORIGIN, PageFiles } from './page-files.js'
import type { Plan } from './sheet.js'
import { messageOf, ShotError } from './shot-error.js'
import { within } from './queue.js'
import { unchanged } from './stamp.js'
import type { Job, PictureFacts } from './types.js'

/** What `pages/runtime.ts` answers. */
export interface Summary {
  /** False: it only draws itself, and is photographed as it is. */
  looks: boolean
  renderer: string | null
  says: string[]
  warnings: string[]
  rows: Look[]
}
export interface Sheet {
  /** Base64. */
  png: string
  pictures: Omit<PictureFacts, 'label' | 'look'>[]
}
/** `bug`: nobody's mistake in the input, so the scene can't be trusted any more. */
export interface Failure {
  failure: string
  bug: boolean
}
export interface PageApi {
  build(input: unknown, options: Record<string, unknown>): Promise<Summary | Failure>
  take(plan: Plan): Promise<Sheet | Failure>
}

/** A page that is broken, not a request that can be put right. */
export class PageError extends ShotError {
  override name = 'PageError'
}

const MOST_LINES = 40

/** Chance as it falls every time: the same input gives the same picture. */
const SAME_CHANCE = `{
  let a = 0x5eed
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  delete globalThis.RTCPeerConnection
  delete globalThis.WebTransport
}`

/** Closes a page; when it doesn't let go, with its whole browser. */
async function end({ browser }: Opened, context: BrowserContext): Promise<void> {
  await within(3000, context.close()).catch(() => browser.close().catch(() => {}))
}

export class Scene {
  /** How long building took, in seconds. */
  seconds = 0
  summary!: Summary
  #lines: string[] = []
  #crashed: (error: Error) => void = () => {}
  #crash = new Promise<never>((_, reject) => (this.#crashed = reject))
  #turn: Promise<unknown> = Promise.resolve()

  private constructor(
    readonly opened: Opened,
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly files: PageFiles,
    /** Everything the page writes is of interest, not only its errors. */
    private readonly chatty: boolean,
  ) {
    this.#crash.catch(() => {})
    page.on('crash', () => this.#crashed(new PageError('The page crashed: most likely it needs too much memory.')))
    page.on('close', () => this.#crashed(new PageError('The page was closed: it took too long, or its browser ended.')))
    page.on('pageerror', (error) => this.#note(`error: ${error.stack?.split('\n').slice(0, 4).join('\n') ?? error}`))
    page.on('console', (message) => {
      const type = message.type()
      if (chatty ? type !== 'debug' : type === 'error') this.#note(`${type}: ${message.text()}`)
    })
  }

  /** Opens the page and builds the input in it. `job.signal` closes it when it takes too long. */
  static async open(opened: Opened, bundle: Bundle, job: Job, signal: AbortSignal): Promise<Scene> {
    const viewport = { width: job.width, height: job.height }
    const context = await opened.browser.newContext({ viewport }).catch((error: unknown) => {
      throw new PageError(messageOf(error).split('\n')[0]!)
    })
    const stop = () => void end(opened, context)
    signal.addEventListener('abort', stop)
    try {
      signal.throwIfAborted()
      const files = new PageFiles(bundle, job.folder)
      await context.addInitScript(SAME_CHANCE)
      await files.serve(context)
      const scene = new Scene(opened, context, await context.newPage(), files, !job.own)
      await scene.#build(job)
      return scene
    } catch (error) {
      stop()
      throw error
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }

  async #build(job: Job): Promise<void> {
    const began = performance.now()
    await this.#alive(this.page.goto(`${ORIGIN}/`, { timeout: 0, waitUntil: 'load' }))
    const answer = await this.#alive(
      this.page.evaluate(
        ([input, options]) => (window as unknown as { formshot: PageApi }).formshot.build(input, options),
        [job.input, job.options] as const,
      ),
    )
    if ('failure' in answer) throw this.#wrong(answer)
    this.summary = answer
    this.seconds = (performance.now() - began) / 1000
  }

  /** Whether what it was built of is still the same on the disk. */
  get fresh(): boolean {
    return unchanged(this.files.read)
  }

  get console(): string[] {
    const refused = [...this.files.refused].map(
      (url) => `refused: ${url} (a page has no network here: put the file beside it and load it by its name)`,
    )
    return [...this.#lines, ...refused]
  }

  /** One after the other: a page has one canvas. */
  async take(plan: Plan): Promise<Sheet> {
    const turn = this.#turn.then(() => (this.summary.looks ? this.#look(plan) : this.#photograph()))
    this.#turn = turn.catch(() => {})
    return turn
  }

  async #look(plan: Plan): Promise<Sheet> {
    const answer = await this.#alive(
      this.page.evaluate((given) => (window as unknown as { formshot: PageApi }).formshot.take(given), plan),
    )
    if ('failure' in answer) throw this.#wrong(answer)
    return answer
  }

  async #photograph(): Promise<Sheet> {
    const began = performance.now()
    const png = await this.#alive(this.page.screenshot({ type: 'png', timeout: 0 }))
    const seconds = (performance.now() - began) / 1000
    return { png: png.toString('base64'), pictures: [{ seconds, says: [], missing: [] }] }
  }

  /** When it is nobody's turn any more. */
  async close(): Promise<void> {
    await this.#turn
    await this.kill()
  }

  /** At once, whatever it is doing. */
  kill(): Promise<void> {
    return end(this.opened, this.context)
  }

  /** A page that is gone answers nothing, so its end is an answer, too. */
  #alive<T>(work: Promise<T>): Promise<T> {
    work.catch(() => {})
    return Promise.race([work, this.#crash]).catch((error: unknown) => {
      throw error instanceof ShotError ? error : new PageError(messageOf(error).split('\n')[0]!)
    })
  }

  #wrong({ failure, bug }: Failure): ShotError {
    const lines = bug && this.console.length ? `\nThe page wrote:\n${this.console.join('\n')}` : ''
    return new (bug ? PageError : ShotError)(failure + lines)
  }

  #note(line: string): void {
    const text = line.length > 600 ? `${line.slice(0, 600)} …` : line
    if (this.#lines.length < MOST_LINES && !this.#lines.includes(text)) this.#lines.push(text)
  }
}
