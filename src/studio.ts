/** Draws jobs: opens the browsers, and keeps the scenes for the next look at them. */
import { type Opened, openBrowser } from './browser.js'
import { type Bundle, Bundles } from './bundle.js'
import { type ClipPlan, type End, endOf, planClip, secondOf, spanOf, timeFor } from './clip.js'
import { kindNamed } from './kinds.js'
import type { Look } from './contract.js'
import { deadline, Late, Queue, until } from './queue.js'
import { fitted, looksOf, planSheet, rowsOf } from './sheet.js'
import { type Film, Gone, PageError, Scene } from './scene.js'
import { ShotError } from './shot-error.js'
import type { ClipFacts, Facts, Job, Shot } from './types.js'

export interface StudioOptions {
  /** So many scenes stay open. Default 8. */
  scenes?: number
  /** So many jobs at once. Default 3: one that hangs doesn't hold up all others. */
  jobs?: number
}

/** The seconds a job may take: those that were asked for, else as many as what it turns out to be needs. */
class Time {
  seconds: number
  #deadline: ReturnType<typeof deadline>

  constructor(private readonly asked: number | undefined) {
    this.seconds = asked ?? USUAL
    this.#deadline = deadline(this.seconds * 1000)
  }

  get signal(): AbortSignal {
    return this.#deadline.signal
  }

  /** From now on. */
  allow(seconds: number): void {
    if (this.asked !== undefined) return
    this.seconds = seconds
    this.#deadline.again(seconds * 1000)
  }

  clear(): void {
    this.#deadline.clear()
  }
}

/** Nobody's mistake: whoever asked can ask another studio. */
export class StudioClosed extends Error {
  override name = 'StudioClosed'
  constructor() {
    super('This studio is closed: make a new one.')
  }
}

/** A scene and who uses it. It is closed when it isn't kept any more and nobody uses it. */
interface Entry {
  key: string
  opened: Opened
  opening: Promise<Scene>
  scene?: Scene
  users: number
  kept: boolean
  /** Ends the building when nobody waits for it any more. */
  stop: AbortController
}

/** When all the jobs with it are pushed out again and again there is something else wrong. */
const TRIES = 3
/** Seconds for everything after the queue. */
const USUAL = 60

const seconds = (since: number) => (performance.now() - since) / 1000
const rounded = (value: number) => Math.round(value * 1000) / 1000

export class Studio {
  #most: number
  #queue: Queue
  #bundles = new Bundles()
  /** On the card, and in software. */
  #browsers = new Map<boolean, Promise<Opened>>()
  /** The one used last is the last. Only what is in here at once, without waiting, keeps two jobs from building the same. */
  #scenes = new Map<string, Entry>()
  #closing = new AbortController()

  constructor({ scenes = 8, jobs = 3 }: StudioOptions = {}) {
    this.#most = scenes
    this.#queue = new Queue(jobs)
  }

  /** What is going on, for `formshot daemon status`. */
  get state(): { jobs: number; scenes: number; browsers: number } {
    return { jobs: this.#queue.length, scenes: this.#scenes.size, browsers: this.#browsers.size }
  }

  /** `signal`: whoever asked is gone. The job ends where it waits; a picture that is being drawn is finished first. */
  async shoot(job: Job, signal?: AbortSignal): Promise<Shot> {
    const wanted = AbortSignal.any([this.#closing.signal, ...(signal ? [signal] : [])])
    return this.#queue.run(async () => {
      const time = new Time(job.timeout)
      try {
        for (let tries = 1; ; tries++) {
          try {
            return await this.#draw(job, AbortSignal.any([wanted, time.signal]), time)
          } catch (error) {
            if (!(error instanceof Gone) || tries === TRIES) throw error
          }
        }
      } finally {
        time.clear()
      }
    }, wanted)
  }

  async close(): Promise<void> {
    if (!this.#closing.signal.aborted) this.#closing.abort(new StudioClosed())
    const browsers = [...this.#browsers.values()]
    this.#browsers.clear()
    this.#scenes.clear()
    await Promise.all(browsers.map((one) => one.then(({ browser }) => browser.close()).catch(() => {})))
  }

  async #draw(asked: Job, signal: AbortSignal, time: Time): Promise<Shot> {
    const { signal: late } = time
    const began = performance.now()
    const times: Facts['seconds'] = { pictures: 0, total: 0 }
    let entry: Entry | undefined
    let opened: Opened | undefined
    let job = asked
    try {
      const [bundle, browser] = await until(
        signal,
        Promise.all([
          this.#bundle(job, (time) => (times.bundle = time)),
          this.#open(job.software, (time) => (times.browser = time)),
        ]),
      )
      opened = browser
      const found = this.#enter(job, bundle, browser)
      entry = found.entry
      const scene = await until(signal, entry.opening)
      if (!found.kept) times.build = scene.seconds
      const { summary } = scene
      job = { ...asked, ...fitted(asked, summary.size), views: viewsOf(asked, summary.views) }
      if (job.clip) refuseStill(job, scene)
      else if (!summary.looks) refuseViews(job)
      if (job.over && !summary.looks) refuseOver(job)
      const rows = rowsOf(summary.rows, job.rows)
      const lasting = job.clip ? await scene.lasts(looksOf({ views: job.views, rows }), signal, late) : []
      const end = endOf(lasting)
      const clip =
        job.clip &&
        planClip(
          job,
          spanOf(job.clip, end),
          rows,
          lasting.flatMap((one) => one.moments ?? []),
        )
      if (clip) time.allow(timeFor(clip.frames, { heavy: lasting.length > 0 && !browser.card }))
      const plan = clip?.sheet ?? { ...planSheet({ ...job, rows }), ...(job.over && { over: job.over }) }
      const started = performance.now()
      const film = clip && (await scene.film(clip, signal, late))
      const { png, pictures } = film ?? (await scene.take(plan, signal, late))
      times.pictures = seconds(started)
      times.total = seconds(began)
      const facts: Facts = {
        ...{ kind: job.kind, name: job.name },
        ...{ width: (clip?.stills ?? plan).width, height: (clip?.stills ?? plan).height },
        ...(film && { clip: clipFacts(clip!, film) }),
        renderer: summary.renderer ?? browser.renderer,
        ...{ browser: browser.name, libs: bundle.libs, kept: found.kept },
        seconds: Object.fromEntries(
          Object.entries(times).map(([key, time]) => [key, rounded(time)]),
        ) as Facts['seconds'],
        ...{ scene: [...summary.says, ...lasting.flatMap((one) => one.says ?? [])] },
        warnings: [...summary.warnings, ...lasting.flatMap((one) => one.warnings ?? [])],
        pictures: pictures.map((one, i) => {
          const { label, look } = plan.cells[i]!
          return { label, look, ...one, seconds: rounded(one.seconds) }
        }),
        ...{ console: scene.console, notes: [...browser.notes, ...(film ? clipNotes(job, film, end) : [])] },
      }
      return { png: Buffer.from(png, 'base64'), facts, ...(film && { video: film.video }) }
    } catch (error) {
      if (this.#closing.signal.aborted) throw this.#closing.signal.reason
      if (error instanceof Late) throw new ShotError(tooLong(job, time.seconds, entry?.scene))
      if (error instanceof PageError && opened) {
        // The page hears of it a little earlier than the browser's end is known.
        await Bun.sleep(100)
        if (!opened.browser.isConnected()) throw new Gone('The browser ended while it was drawing.')
      }
      throw error
    } finally {
      if (entry) await this.#leave(entry)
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
    if (this.#closing.signal.aborted) {
      await opened.browser.close()
      throw this.#closing.signal.reason
    }
    opened.browser.on('disconnected', () => {
      forget()
      for (const entry of this.#scenes.values()) if (entry.opened === opened) this.#forget(entry)
    })
    took(seconds(began))
    return opened
  }

  /** The scene of this input, built or being built, with this job as one of its users until it leaves. */
  #enter(job: Job, bundle: Bundle, opened: Opened): { entry: Entry; kept: boolean } {
    const key = keyOf(job, bundle)
    const kept = this.#scenes.get(key)
    if (kept) {
      this.#scenes.delete(key)
      // Not when a file it was built with has changed.
      if (kept.opened === opened && !kept.scene?.ended && kept.scene?.fresh !== false) {
        this.#scenes.set(key, kept)
        kept.users++
        return { entry: kept, kept: true }
      }
      this.#forget(kept)
    }
    const stop = new AbortController()
    const opening = Scene.open(opened, bundle, job, stop.signal)
    const entry: Entry = { key, opened, opening, users: 1, kept: true, stop }
    this.#scenes.set(key, entry)
    opening.then(
      (scene) => (entry.scene = scene),
      () => this.#forget(entry),
    )
    for (const old of this.#scenes.values()) {
      if (this.#scenes.size <= this.#most) break
      this.#forget(old)
    }
    return { entry, kept: false }
  }

  /** Whoever is the last one of a scene that isn't kept closes it. */
  async #leave(entry: Entry): Promise<void> {
    entry.users--
    if (entry.users) return
    // One that isn't ready may never be: an endless loop is ended here.
    if (!entry.scene || entry.scene.ended) this.#forget(entry)
    await this.#endUnused(entry)
  }

  /** The next job with this input builds it anew. */
  #forget(entry: Entry): void {
    if (this.#scenes.get(entry.key) === entry) this.#scenes.delete(entry.key)
    entry.kept = false
    void this.#endUnused(entry)
  }

  async #endUnused(entry: Entry): Promise<void> {
    if (entry.kept || entry.users) return
    entry.stop.abort(new Gone('Nobody waits for it any more.'))
    const scene = await entry.opening.catch(() => undefined)
    if (scene && !scene.ended) await scene.kill()
  }
}

/** Its own when nobody said from where, in no row either. */
function viewsOf({ views, rows }: Job, own: Look[] | undefined): Look[] {
  const said = views.length > 1 || Object.keys(views[0] ?? {}).length || rows.some(({ view }) => view !== undefined)
  return said || !own?.length ? views : own
}

/** A page that only draws itself can't be asked for anything. */
function refuseViews({ name, views, rows }: Job): void {
  if (views.length === 1 && rows.length === 1 && !Object.keys(views[0]!).length) return
  throw new ShotError(
    `${name} has one picture and no views: it only sets \`window.ready = true\`. For several views it has to \`export const build\` (docs/design.md, "The page contract").`,
  )
}

/** A photograph of the page is taken outside of it. */
function refuseOver({ name }: Job): void {
  throw new ShotError(
    `${name} is photographed as it is, so it can't be laid over a drawing: for that it has to \`export const build\` (docs/design.md, "The page contract").`,
  )
}

/** A clip asks for a second each time, and a page that can't be asked for one would stand still in it. */
function refuseStill({ name, own, kind }: Job, { summary }: Scene): void {
  if (summary.moves) return
  if (own)
    throw new ShotError(
      `Nothing moves in ${name}, so there is no clip of it: ask for a picture${kindNamed(kind)?.films ? ', or for a film (--film tour.film.yaml)' : ''}.`,
    )
  throw new ShotError(
    summary.looks
      ? `${name} doesn't say that it can move: its build has to return \`moves: true\`, and its look has to draw the second it gets as \`at\` (docs/design.md, "The page contract").`
      : `${name} is photographed as it is and can't move: for a clip it has to \`export const build\`, which returns \`moves: true\` and a look that draws the second it gets as \`at\` (docs/design.md, "The page contract").`,
  )
}

function clipFacts(plan: ClipPlan, { format, codec, bytes, seconds, dark }: Film): ClipFacts {
  const { sheet, from, fps, frames, stills } = plan
  return {
    ...{
      format,
      codec,
      from,
      to: rounded(secondOf(plan, frames)),
      fps,
      frames,
      width: sheet.width,
      height: sheet.height,
    },
    bytes,
    seconds: { drawing: rounded(seconds.drawing), encoding: rounded(seconds.encoding) },
    stills: stills.cells.map(({ frame }) => rounded(secondOf(plan, frame))),
    ...(dark && { dark: dark.map(([from, to]) => [rounded(from), rounded(to)] as [number, number]) }),
  }
}

function clipNotes({ clip, width, height }: Job, { format }: Film, end: End | undefined): string[] {
  return [
    ...(end && !end.goesOn && clip!.to !== undefined && clip!.to > end.seconds + 0.005
      ? [`It is over at ${end.seconds.toFixed(2)} s, and so is the clip.`]
      : []),
    ...(!clip!.format && format === 'webm'
      ? ['WebM and not MP4: this browser writes no H.264, or none this large. Google Chrome does.']
      : []),
    ...(width % 2 || height % 2 ? ['A video needs even sides: its pictures are a pixel larger than asked.'] : []),
  ]
}

/** Different inputs never share a page. The size counts where the page itself may ask for it. */
function keyOf(job: Job, bundle: Bundle): string {
  const { software, input, options, folder, root, rootAs, own, width, height } = job
  const size = own ? null : [width, height]
  return new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([bundle.hash, software, folder, root, rootAs, size, options, input ?? null]))
    .digest('hex')
}

function tooLong({ name, clip }: Job, timeout: number, scene: Scene | undefined): string {
  const lines = scene?.console.length ? `\nThe page wrote:\n${scene.console.join('\n')}` : ''
  if (scene)
    return `${clip ? 'The clip' : 'The pictures'} of ${name} took more than ${timeout} s: ask for ${clip ? 'fewer seconds, a lower fps, smaller pictures,' : 'fewer or smaller ones,'} or a longer timeout.${lines}`
  return (
    `${name} was not built within ${timeout} s. A page has to set \`window.ready = true\` when it has drawn, or to \`export const build\`; ` +
    `an endless loop in it ends here, too. For something large ask for a longer timeout.`
  )
}

/** One job in a browser of its own, which is closed again; at once when `signal` goes off. For several, keep a `Studio`. */
export async function shootAlone(job: Job, signal: AbortSignal = new AbortController().signal): Promise<Shot> {
  signal.throwIfAborted()
  const studio = new Studio({ scenes: 1 })
  try {
    return await until(signal, studio.shoot(job))
  } finally {
    await studio.close()
  }
}
