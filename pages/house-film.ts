/**
 * A film of a house: formhouse's own words for a camera and for what changes meanwhile (`film()`), read and checked by
 * formhouse, and drawn by its projector for any second.
 */
import { type Film, type House, keyTimes, type Rehearsal, rehearse } from 'formhouse'
import * as agent from 'formhouse/agent'
import { Projector, type Stage } from 'formhouse/view'
import type { Frame, Lasting, Look, Taken } from '../src/contract.js'

const HOW = `A clip of a house is a film: a file (--film tour.film.yaml), or its keys as they are: --film '[{focus: house, from: south-west}, {orbit: 180, seconds: 8}]'.`

/** Darker than this (0 to 1) one hardly sees anything: formhouse's own measure for its stills. */
const DARK = 0.07
/** In a fade a picture that is blacker than this says nothing any more about what is under it. */
const BLACK = 0.8

type Bag = Record<string, unknown>
const isBag = (value: unknown): value is Bag => typeof value === 'object' && value !== null && !Array.isArray(value)

interface Ready {
  /** As it was given: another job has another one, also when it says the same. */
  given: unknown
  written: unknown
  film: Film
  rehearsal: Rehearsal
}

export class Films {
  #projector: Projector
  #now?: Ready
  #dim = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true })!
  #print = document.createElement('canvas').getContext('2d')!

  constructor(private stage: Stage) {
    // Nobody looks at the house itself in between, so there is nothing to draw again.
    this.#projector = new Projector(stage, { container: document.createElement('div'), draw() {}, restore() {} })
  }

  lasts({ film: given }: Look): Lasting {
    if (given === undefined) throw new Error(HOW)
    const { film, written, rehearsal } = this.#read(given)
    const { house } = this.stage
    const things = isBag(written) && written.things !== undefined ? [written.things].flat() : []
    const lines = agent.filmReport(house, agent.tryFilm(house, film), things).text.split('\n')
    return {
      seconds: rehearsal.seconds,
      moments: momentsOf(rehearsal),
      says: lines.filter((line) => !line.startsWith('- ') && line !== 'Look at these:'),
      warnings: lines.filter((line) => line.startsWith('- ')).map((line) => line.slice(2)),
    }
  }

  async look(look: Look, { width, height, all, clip }: Frame): Promise<Taken> {
    const strange = Object.keys(look).find((key) => key !== 'film' && key !== 'at')
    if (strange) throw new Error(`A film view has no "${strange}": only film and at.`)
    const { film: given, at = 0 } = look
    if (clip?.at === 0 && new Set(all.map(({ film }) => film)).size > 1)
      throw new Error('One film at a time: each is a clip of its own.')
    if (typeof at !== 'number' || !Number.isFinite(at))
      throw new Error(`at is a number of seconds, not ${JSON.stringify(at)}.`)
    const { film, rehearsal } = this.#read(given)
    const { seconds } = rehearsal
    if (!(at >= 0 && at <= seconds)) throw new Error(`The film goes from 0 to ${short(seconds)} s, not to ${at}.`)
    if (!clip?.at) await this.#prepare(film)
    const canvas = this.#projector.lend(film, width, height).draw(at)
    const { shot, black } = rehearsal.viewAt(at)
    const dark = black < BLACK && this.#brightness(canvas) / (1 - black) < DARK
    const words = rehearsal.wordsAt(at)
    return {
      picture: words ? this.#withWords(canvas, words) : canvas,
      ...(dark && { dark }),
      ...(!clip && { says: [`second ${short(at)} of ${short(seconds)}, shot ${shot + 1}`] }),
    }
  }

  #read(given: unknown): Ready {
    if (this.#now?.given !== given) {
      const { house } = this.stage
      const written = typeof given === 'string' ? kept(house, given) : given
      const film = filmOf(house, written)
      this.#now = { given, written, film, rehearsal: rehearse(house, film) }
    }
    return this.#now!
  }

  /**
   * Anew for each clip and each single picture: what falls and what casts a shadow goes on from the picture before, and
   * the same film has to look the same whatever was drawn earlier.
   */
  async #prepare(film: Film): Promise<void> {
    const { materials } = this.stage
    await materials.loaded()
    this.#projector.forget()
    sameChance(() => this.#projector.load(film))
    // A surface only the film shows. Once it is there the projector has let go of what it had made of it.
    await materials.loaded()
    sameChance(() => this.#projector.load(film))
  }

  #brightness(canvas: HTMLCanvasElement): number {
    const { width, height } = this.#dim.canvas
    this.#dim.drawImage(canvas, 0, 0, width, height)
    const { data } = this.#dim.getImageData(0, 0, width, height)
    let sum = 0
    for (let i = 0; i < data.length; i += 4) sum += data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11
    return sum / (width * height) / 255
  }

  /** What is said, at the lower edge, as the apps show it. */
  #withWords(picture: HTMLCanvasElement, words: string): HTMLCanvasElement {
    const pen = this.#print
    const { width, height } = Object.assign(pen.canvas, { width: picture.width, height: picture.height })
    pen.drawImage(picture, 0, 0)
    const size = Math.max(10, Math.round(Math.min(width, height) / 28))
    pen.font = `${size}px sans-serif`
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    const lines = broken(words, (text) => pen.measureText(text).width <= width - 5 * size)
    const line = size * 1.6
    for (const [i, text] of lines.entries()) {
      const y = height - size - (lines.length - i - 0.5) * line
      const wide = pen.measureText(text).width + size
      pen.fillStyle = 'rgb(0 0 0 / 0.6)'
      pen.fillRect((width - wide) / 2, y - line / 2, wide, line)
      pen.fillStyle = '#fff'
      pen.fillText(text, width / 2, y)
    }
    return pen.canvas
  }
}

/** On a longer way one looks once more, halfway. */
const LONG = 4.5

/** Where a film is worth a look: at each key, or as soon as nothing lies over the picture there any more. */
function momentsOf(rehearsal: Rehearsal): number[] {
  const { shots, viewAt } = rehearsal
  const keys = keyTimes(rehearsal)
  return keys.flatMap(({ shot, time }, i) => {
    const { from, until } = shots[shot]!
    const next = keys[i + 1]
    const end = next?.shot === shot ? next.time : until
    const clear = (at: number) => {
      const seen = at >= from && at < until ? viewAt(at) : undefined
      return seen?.shot === shot && !seen.before && seen.black < 0.1
    }
    const near = (wish: number) => {
      for (let off = 0; off < until - from; off += 0.05)
        for (const at of [wish + off, wish - off]) if (clear(at)) return [at]
      return []
    }
    return [...near(time), ...(end - time > LONG ? near((time + end) / 2) : [])]
  })
}

const short = (seconds: number) => String(Math.round(seconds * 100) / 100)

/** Into lines that fit. */
function broken(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = []
  for (const word of text.split(/\s+/)) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word
    if (lines.length && fits(longer)) lines[lines.length - 1] = longer
    else lines.push(word)
  }
  return lines
}

/** Snow falls by chance: each time by the same. */
function sameChance(work: () => void): void {
  const { random } = Math
  let seed = 1
  Math.random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647
  try {
    work()
  } finally {
    Math.random = random
  }
}

// ── What is written ─────────────────────────────────────────────────────────

/** One of the house's own films (`house.films`), by its id or its name. */
function kept(house: House, name: string): unknown {
  const found = agent.findKept?.(house, name)
  if (found) {
    const { id: _, name: __, ...written } = found
    return written
  }
  const names = (house.films ?? []).map(({ id }) => id)
  throw new Error(
    `This house has no film "${name}"${names.length ? `, but ${names.join(', ')}` : ' of its own'}. A film from a file: --film tour.film.yaml.`,
  )
}

const refused = (lines: string[]) =>
  new Error(`The film has errors and is not drawn:\n${lines.map((line) => `- ${line}`).join('\n')}`)

function filmOf(house: House, written: unknown): Film {
  const programs = onlyInPrograms(written)
  if (programs.length) throw refused(programs)
  try {
    return agent.readFilm(house, written)
  } catch (error) {
    const mistakes = mistakesIn(house, written)
    throw refused(mistakes.length ? mistakes : [messageOf(error)])
  }
}

const listOf = (value: unknown): unknown[] => (value === undefined ? [] : [value].flat())

/** formhouse's words also have some for a program that has just moved things; a film alone has no such program. */
function onlyInPrograms(written: unknown): string[] {
  const { shots, things } = isBag(written) && written.shots !== undefined ? written : { shots: written, things: [] }
  const why =
    'needs a program that has moved something before: here give things the way with keys: [{by: [x, y, z]}, …]'
  return [
    ...listOf(shots).flatMap((one, i) =>
      isBag(one) && one.follow !== undefined ? [`shot ${i + 1}: follow ${why}`] : [],
    ),
    ...listOf(things).flatMap((one, i) =>
      isBag(one) && (one.way !== undefined || one.from === 'before')
        ? [`things ${i + 1}: ${one.way === undefined ? 'from: before' : 'way'} ${why}`]
        : [],
    ),
  ]
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** formhouse stops at the first mistake; every shot and every change read by itself has its own. */
function mistakesIn(house: House, written: unknown): string[] {
  if (!isBag(written) || !Array.isArray(written.shots)) return []
  const { shots, things } = written
  const tried = (list: unknown[], word: string, read: (one: unknown) => unknown) =>
    list.flatMap((one, i) => {
      try {
        read(one)
        return []
      } catch (error) {
        return [messageOf(error).replace(new RegExp(`^${word} 1\\b`), `${word} ${i + 1}`)]
      }
    })
  const wrong = tried(shots, 'shot', (one) => agent.readFilm(house, [one]))
  // Changes count from a shot, so they are only read when all of those are right.
  return wrong.length
    ? wrong
    : tried(listOf(things), 'things', (one) => agent.readFilm(house, shots, { things: [one] }))
}
