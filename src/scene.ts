/** One page with one thing built in it: it stays open for the next camera. */
import type { BrowserContext, Page } from 'playwright-core'
import { type Bundle, filmScript } from './bundle.js'
import type { Opened } from './browser.js'
import type { ClipPlan } from './clip.js'
import type { Lasting, Look } from './contract.js'
import { ORIGIN, PageFiles } from './page-files.js'
import type { Plan } from './sheet.js'
import { messageOf, ShotError } from './shot-error.js'
import { deadline, until } from './queue.js'
import { unchanged } from './stamp.js'
import type { ClipFacts, Job, PictureFacts } from './types.js'

/** What `pages/runtime.ts` answers. */
export interface Summary {
  /** False: it only draws itself, and is photographed as it is. */
  looks: boolean
  /** `look` takes the second to show. */
  moves: boolean
  /** It knows how long a look goes on. */
  lasts: boolean
  size?: { width: number; height: number }
  /** Those to show when nobody asks for any. */
  views?: Look[]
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
/** A clip: `png` are its stills; the video stays in the page and is taken from there in pieces. */
export interface Film extends Sheet, Pick<ClipFacts, 'format' | 'codec' | 'bytes' | 'seconds' | 'dark'> {}
/** `bug`: nobody's mistake in the input, so the scene can't be trusted any more. */
export interface Failure {
  failure: string
  bug: boolean
}
export interface PageApi {
  build(input: unknown, options: Record<string, unknown>): Promise<Summary | Failure>
  lasts(looks: Look[]): Promise<Lasting[] | Failure>
  take(plan: Plan): Promise<Sheet | Failure>
  clip(plan: ClipPlan): Promise<Film | Failure>
  /** Bytes of the video, as base64; null after `stop`. */
  piece(from: number, to: number): Promise<string | null>
  /** Ends a clip that is being drawn, and forgets one that is done. */
  stop(): void
}

/** A page that is broken, not a request that can be put right. */
export class PageError extends ShotError {
  override name = 'PageError'
}

/** The page, or its browser, was ended because of another job: this one can be drawn anew. */
export class Gone extends PageError {
  override name = 'Gone'
}

const MOST_LINES = 40
/** Bytes of a video that leave the page at once. */
const PIECE = 4_000_000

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
  const { signal, clear } = deadline(3000)
  await until(signal, context.close())
    .catch(async () => {
      if (signal.aborted) await browser.close()
    })
    .catch(() => {})
  clear()
}

export class Scene {
  /** How long building took, in seconds. */
  seconds = 0
  summary!: Summary
  #lines: string[] = []
  #crashed: (error: Error) => void = () => {}
  #crash = new Promise<never>((_, reject) => (this.#crashed = reject))
  #turn: Promise<unknown> = Promise.resolve()
  #ended = false

  private constructor(
    readonly opened: Opened,
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly files: PageFiles,
    /** Everything the page writes is of interest, not only its errors. */
    private readonly chatty: boolean,
  ) {
    this.#crash.catch(() => {})
    files.photograph = (from, size) => (from === page.mainFrame() ? this.#shown(size) : undefined)
    page.on('crash', () => this.#crashed(new PageError('The page crashed: most likely it needs too much memory.')))
    page.on('close', () => this.#crashed(new PageError('The page was closed: it took too long, or its browser ended.')))
    page.on('pageerror', (error) => this.#note(`error: ${error.stack?.split('\n').slice(0, 4).join('\n') ?? error}`))
    page.on('console', (message) => {
      const type = message.type()
      if (chatty ? type !== 'debug' : type === 'error') this.#note(`${type}: ${message.text()}`)
    })
  }

  /** Opens the page and builds the input in it. When `signal` goes off it is closed again before this fails. */
  static async open(opened: Opened, bundle: Bundle, job: Job, signal: AbortSignal): Promise<Scene> {
    signal.throwIfAborted()
    const viewport = { width: job.width, height: job.height }
    const context = await opened.browser.newContext({ viewport }).catch((error: unknown) => {
      throw new PageError(messageOf(error).split('\n')[0]!)
    })
    const files = new PageFiles(bundle, job)
    const opening = async () => {
      await context.addInitScript(SAME_CHANCE)
      await files.serve(context)
      const scene = new Scene(opened, context, await context.newPage(), files, !job.own)
      await scene.#build(job)
      return scene
    }
    try {
      return await until(signal, opening())
    } catch (error) {
      await end(opened, context)
      throw error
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
    const refused = [...this.files.refused].map((line) => `refused: ${line}`)
    return [...this.#lines, ...refused]
  }

  /**
   * One after the other: a page has one canvas. Whoever gives up while it is the turn of others (`signal`) just leaves. In
   * its own turn only its time ends it (`late`), and the page with it: nothing else stops code that runs there.
   */
  async #inTurn<T>(work: () => Promise<T>, signal: AbortSignal, late: AbortSignal): Promise<T> {
    let begun = false
    const turn = this.#turn.then(async () => {
      signal.throwIfAborted()
      if (this.#ended) throw new Gone('The page was closed because of another job.')
      begun = true
      try {
        return await until(late, work())
      } catch (error) {
        if (late.aborted || error instanceof PageError) await this.kill()
        throw error
      }
    })
    this.#turn = turn.catch(() => {})
    // Its own turn is seen through to its end, also when nobody wants the picture any more: the next one needs the page.
    return until(signal, turn).catch((error: unknown) => {
      if (begun) return turn
      throw error
    })
  }

  take(plan: Plan, signal: AbortSignal, late: AbortSignal): Promise<Sheet> {
    return this.#inTurn(() => (this.summary.looks ? this.#look(plan) : this.#photograph()), signal, late)
  }

  /** Of each look that has an end of its own; empty when this kind knows of none. */
  async lasts(looks: Look[], signal: AbortSignal, late: AbortSignal): Promise<Lasting[]> {
    if (!this.summary.lasts) return []
    return this.#inTurn(
      async () => {
        const answer = await this.#alive(
          this.page.evaluate((given) => (window as unknown as { formshot: PageApi }).formshot.lasts(given), looks),
        )
        if ('failure' in answer) throw this.#wrong(answer)
        return answer
      },
      signal,
      late,
    )
  }

  film(plan: ClipPlan, signal: AbortSignal, late: AbortSignal): Promise<Film & { video: Uint8Array }> {
    return this.#inTurn(() => this.#film(plan, signal), signal, late)
  }

  /** Unlike a picture a clip can take long: it is ended between two frames when nobody waits for it any more. */
  async #film(plan: ClipPlan, signal: AbortSignal): Promise<Film & { video: Uint8Array }> {
    // Here, where it can say why it is missing.
    await filmScript()
    signal.throwIfAborted()
    const stop = () =>
      void this.page.evaluate(() => (window as unknown as { formshot: PageApi }).formshot.stop()).catch(() => {})
    signal.addEventListener('abort', stop, { once: true })
    try {
      const answer = await this.#alive(
        this.page.evaluate((given) => (window as unknown as { formshot: PageApi }).formshot.clip(given), plan),
      )
      signal.throwIfAborted()
      if ('failure' in answer) throw this.#wrong(answer)
      const pieces: Buffer[] = []
      for (let from = 0; from < answer.bytes; from += PIECE) {
        signal.throwIfAborted()
        const ends = [from, from + PIECE] as const
        const text = await this.#alive(
          this.page.evaluate((at) => (window as unknown as { formshot: PageApi }).formshot.piece(...at), ends),
        )
        // Only `stop` takes it away, so the page is well.
        if (text === null) throw signal.aborted ? signal.reason : new PageError('The page has lost its video.')
        pieces.push(Buffer.from(text, 'base64'))
      }
      stop()
      return { ...answer, video: Buffer.concat(pieces) }
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }

  async #look(plan: Plan): Promise<Sheet> {
    const answer = await this.#alive(
      this.page.evaluate((given) => (window as unknown as { formshot: PageApi }).formshot.take(given), plan),
    )
    if ('failure' in answer) throw this.#wrong(answer)
    return answer
  }

  /** What the page shows, for a page that asks while it draws. A kept one may have been opened for another size. */
  async #shown(size: { width: number; height: number }): Promise<Buffer> {
    const now = this.page.viewportSize()
    if (now?.width !== size.width || now.height !== size.height) await this.page.setViewportSize(size)
    return this.page.screenshot({ type: 'png', timeout: 0 })
  }

  async #photograph(): Promise<Sheet> {
    const began = performance.now()
    const png = await this.#alive(this.page.screenshot({ type: 'png', timeout: 0 }))
    const seconds = (performance.now() - began) / 1000
    return { png: png.toString('base64'), pictures: [{ seconds, says: [], missing: [] }] }
  }

  get ended(): boolean {
    return this.#ended
  }

  /** At once, whatever it is doing. */
  kill(): Promise<void> {
    this.#ended = true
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
