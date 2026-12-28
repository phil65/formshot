/** Draws jobs: opens the browsers, and keeps the scenes for the next look at them. */
import { type Opened, openBrowser } from './browser.js'
import { type Bundle, Bundles } from './bundle.js'
import { Late, Queue, within } from './queue.js'
import { rowsOf, planSheet } from './sheet.js'
import { PageError, Scene } from './scene.js'
import { ShotError } from './shot-error.js'
import type { Facts, Job, Shot } from './types.js'

export interface StudioOptions {
  /** So many scenes stay open. Default 8. */
  scenes?: number
  /** So many jobs at once. Default 3: one that hangs doesn't hold up all others. */
  jobs?: number
}

/** With it all its pages: no fault of the job. */
class BrowserGone extends PageError {}

const seconds = (since: number) => (performance.now() - since) / 1000
const rounded = (value: number) => Math.round(value * 1000) / 1000

export class Studio {
  #most: number
  #queue: Queue
  #bundles = new Bundles()
  /** On the card, and in software. */
  #browsers = new Map<boolean, Promise<Opened>>()
  /** The one used last is the last. */
  #scenes = new Map<string, Promise<Scene>>()
  #closed = false

  constructor({ scenes = 8, jobs = 3 }: StudioOptions = {}) {
    this.#most = scenes
    this.#queue = new Queue(jobs)
  }

  /** What is going on, for `formshot daemon status`. */
  get state(): { jobs: number; scenes: number; browsers: number } {
    return { jobs: this.#queue.length, scenes: this.#scenes.size, browsers: this.#browsers.size }
  }

  /** `signal`: whoever asked is gone; a job that waits is not begun then. */
  shoot(job: Job, signal?: AbortSignal): Promise<Shot> {
    return this.#queue.run(async () => {
      if (this.#closed) throw new Error('This studio is closed: make a new one.')
      try {
        return await this.#draw(job)
      } catch (error) {
        // The browser died, most likely of another job: once more in a new one.
        if (!(error instanceof BrowserGone) || this.#closed) throw error
        return this.#draw(job)
      }
    }, signal)
  }

  async close(): Promise<void> {
    this.#closed = true
    const browsers = [...this.#browsers.values()]
    this.#browsers.clear()
    this.#scenes.clear()
    await Promise.all(browsers.map((one) => one.then(({ browser }) => browser.close()).catch(() => {})))
  }

  async #draw(job: Job): Promise<Shot> {
    const began = performance.now()
    const late = new AbortController()
    let scene: Scene | undefined
    let opened: Opened | undefined
    const work = async (): Promise<Shot> => {
      const times: Facts['seconds'] = { pictures: 0, total: 0 }
      const [bundle, browser] = await Promise.all([
        this.#bundle(job, (time) => (times.bundle = time)),
        this.#open(job.software, (time) => (times.browser = time)),
      ])
      opened = browser
      const found = await this.#scene(job, bundle, browser, late.signal)
      scene = found.scene
      if (!found.kept) times.build = scene.seconds
      const { summary } = scene
      if (!summary.looks && (job.views.length > 1 || job.rows.length > 1 || Object.keys(job.views[0]!).length)) {
        throw new ShotError(
          `${job.name} has one picture and no views: it only sets \`window.ready = true\`. For several views it has to \`export const build\` (docs/design.md, "The page contract").`,
        )
      }
      const plan = planSheet({ ...job, rows: rowsOf(summary.rows, job.rows) })
      const started = performance.now()
      const { png, pictures } = await scene.take(plan)
      times.pictures = seconds(started)
      times.total = seconds(began)
      const facts: Facts = {
        ...{ kind: job.kind, name: job.name, width: plan.width, height: plan.height },
        ...{
          renderer: summary.renderer ?? browser.renderer,
          browser: browser.name,
          libs: bundle.libs,
          kept: found.kept,
        },
        seconds: Object.fromEntries(
          Object.entries(times).map(([key, time]) => [key, rounded(time)]),
        ) as Facts['seconds'],
        ...{ scene: summary.says, warnings: summary.warnings },
        pictures: pictures.map((one, i) => {
          const { label, look } = plan.cells[i]!
          return { label, look, ...one, seconds: rounded(one.seconds) }
        }),
        ...{ console: scene.console, notes: browser.notes },
      }
      return { png: Buffer.from(png, 'base64'), facts }
    }
    try {
      return await within(job.timeout * 1000, work())
    } catch (error) {
      if (error instanceof Late) {
        late.abort(new PageError('It took too long.'))
        if (scene) await this.#drop(scene)
        throw new ShotError(tooLong(job, scene))
      }
      if (!(error instanceof PageError)) throw error
      if (scene) await this.#drop(scene)
      // The page hears of it a little earlier than the browser's end is known.
      await Bun.sleep(100)
      throw opened && !opened.browser.isConnected() ? new BrowserGone('The browser ended while it was drawing.') : error
    }
  }

  async #bundle({ entry, own, lib }: Job, took: (time: number) => void): Promise<Bundle> {
    const began = performance.now()
    const { bundle, fresh } = await this.#bundles.get({ entry, own, ...(lib && { lib }) })
    if (fresh) took(seconds(began))
    return bundle
  }

  async #open(software: boolean, took: (time: number) => void): Promise<Opened> {
    const kept = this.#browsers.get(software)
    if (kept) return kept
    const began = performance.now()
    const opening = openBrowser(software)
    this.#browsers.set(software, opening)
    const forget = () => this.#browsers.get(software) === opening && this.#browsers.delete(software)
    opening.catch(forget)
    const opened = await opening
    if (this.#closed) await opened.browser.close()
    opened.browser.on('disconnected', () => {
      forget()
      void this.#forgetScenes((scene) => scene.opened === opened)
    })
    took(seconds(began))
    return opened
  }

  async #scene(
    job: Job,
    bundle: Bundle,
    opened: Opened,
    signal: AbortSignal,
  ): Promise<{ scene: Scene; kept: boolean }> {
    const key = keyOf(job, bundle)
    const kept = await this.#scenes.get(key)?.catch(() => undefined)
    if (kept && kept.opened === opened) {
      // A file it was built with has changed.
      if (kept.fresh) {
        const promise = this.#scenes.get(key)
        if (promise) {
          this.#scenes.delete(key)
          this.#scenes.set(key, promise)
          return { scene: kept, kept: true }
        }
      }
      void kept.close()
    }
    const opening = Scene.open(opened, bundle, job, signal)
    this.#scenes.delete(key)
    this.#scenes.set(key, opening)
    opening.catch(() => this.#scenes.get(key) === opening && this.#scenes.delete(key))
    for (const [old, scene] of this.#scenes) {
      if (this.#scenes.size <= this.#most) break
      this.#scenes.delete(old)
      void scene.then((one) => one.close()).catch(() => {})
    }
    return { scene: await opening, kept: false }
  }

  async #forgetScenes(which: (scene: Scene) => boolean): Promise<void> {
    for (const [key, opening] of [...this.#scenes]) {
      const scene = await opening.catch(() => undefined)
      if ((!scene || which(scene)) && this.#scenes.get(key) === opening) this.#scenes.delete(key)
    }
  }

  /** Ends a page that is broken or hangs. */
  async #drop(scene: Scene): Promise<void> {
    await this.#forgetScenes((one) => one === scene)
    await scene.kill()
  }
}

/** Different inputs never share a page. The size counts where the page itself may ask for it. */
function keyOf(job: Job, bundle: Bundle): string {
  const { software, input, options, folder, own, width, height } = job
  const size = own ? null : [width, height]
  return new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([bundle.hash, software, folder, size, options, input ?? null]))
    .digest('hex')
}

function tooLong({ timeout, name }: Job, scene: Scene | undefined): string {
  const lines = scene?.console.length ? `\nThe page wrote:\n${scene.console.join('\n')}` : ''
  if (scene)
    return `The pictures of ${name} took more than ${timeout} s: ask for fewer or smaller ones, or a longer timeout.${lines}`
  return (
    `${name} was not built within ${timeout} s. A page has to set \`window.ready = true\` when it has drawn, or to \`export const build\`; ` +
    `an endless loop in it ends here, too. For something large ask for a longer timeout.`
  )
}

/** One job in a browser of its own, which is closed again. For several, keep a `Studio`. */
export async function shootAlone(job: Job): Promise<Shot> {
  const studio = new Studio({ scenes: 1 })
  try {
    return await studio.shoot(job)
  } finally {
    await studio.close()
  }
}
