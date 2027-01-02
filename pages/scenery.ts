/**
 * A whole place (`village.scenery.yaml`): formhouse grows it here from its file. Rows are other versions of it, another seed
 * above all, and it is seen as a map, from above, or from where somebody stands in it.
 */
import type { FileContent } from 'formhouse'
import {
  describeScenery,
  type Grown,
  measureLayout,
  measureLine,
  growScenery,
  type Scenery,
  SceneryMemory,
  styleLines,
} from 'formhouse/scenery'
import type { Build, Frame, Host, Look, Taken } from '../src/contract.js'
import { type Before, drawMap, type Extent, extentOf } from './scenery-map.js'
import { PlaceStage } from './scenery-stage.js'
import { ThingStage } from './scenery-thing.js'
import { lookoutOf, placeIn, thingIn, VIEW_FIELDS, wantedOf } from './scenery-views.js'

/** So many versions stay grown for the next look; a larger sheet has all of its own until it is done. */
const KEPT = 24
/** One of them says how a place is laid out: a row that brings another one has no use for the one of the file. */
const LAYOUTS = ['village', 'city', 'layout']

type Data = Record<string, unknown>
interface Version {
  grown: Grown
  /** The plots with a house; there is no house yet when only the layout has grown. */
  used: Set<string>
  seconds: number
  warnings: string[]
}
const isRecord = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file with what a row says otherwise: `options` and the like field by field, and `null` takes something away. */
export function versionOf(file: Data, look: Look): Data {
  const said = Object.entries(look).filter(([field]) => !VIEW_FIELDS.includes(field))
  const brings = said.some(([field, value]) => LAYOUTS.includes(field) && value !== null)
  const mine = Object.fromEntries(
    Object.entries(file).filter(([field]) => !brings || !LAYOUTS.includes(field) || field in look),
  )
  for (const [field, value] of said) {
    if (value === null) delete mine[field]
    else mine[field] = isRecord(value) && isRecord(mine[field]) ? { ...mine[field], ...value } : value
  }
  return mine
}

export const build: Build = async (input, host) => {
  if (!isRecord(input)) throw new Error('A scenery is an object: {style: fachwerk, village: {houses: 40}}.')
  const places = new Places(input, host)
  return { look: (look, frame) => places.look(look, frame) }
}

/** What a sheet needs again for each of its pictures. */
interface Sheet {
  versions: Map<string, Promise<Version>>
  /** Metres a pixel. */
  scale?: Promise<number>
}

class Places {
  #grown = new Map<string, Promise<Version>>()
  /** By `frame.all`, and gone with it. */
  #sheets = new WeakMap<Look[], Sheet>()
  #memory = new SceneryMemory()
  /** Only there once somebody wants more than a map. */
  #stage: PlaceStage | undefined
  #things: ThingStage | undefined

  constructor(
    private readonly file: Data,
    private readonly host: Host,
  ) {}

  /** Which version of the place a look shows, and whether only its layout is needed for that. */
  #keyOf(look: Look): string {
    const isPlan = wantedOf(look).view === 'layout'
    return (isPlan ? 'layout ' : '') + keyOf(versionOf(this.file, look))
  }

  #sheetOf(all: Look[]): Sheet {
    const sheet = this.#sheets.get(all) ?? { versions: new Map() }
    this.#sheets.set(all, sheet)
    return sheet
  }

  version(look: Look, all: Look[]): Promise<Version> {
    const key = this.#keyOf(look)
    const { versions } = this.#sheetOf(all)
    const version =
      versions.get(key) ??
      this.#grown.get(key) ??
      this.#grow(versionOf(this.file, look), wantedOf(look).view === 'layout')
    versions.set(key, version)
    this.#grown.delete(key)
    this.#grown.set(key, version)
    version.catch(() => this.#grown.delete(key))
    if (this.#grown.size > KEPT) this.#grown.delete(this.#grown.keys().next().value!)
    return version
  }

  async #grow(scenery: Data, isPlan: boolean): Promise<Version> {
    const read = async (name: string): Promise<FileContent> =>
      (await this.host.file(name)) ?? new Error(`there is no file "${name}" beside the scenery`)
    const began = performance.now()
    const options = {
      read,
      memory: this.#memory,
      // By the name of its file, with or without its ending.
      styleOf: async (name: string) => {
        const file = (await this.host.file(name)) ?? (await this.host.file(`${name}.style.ts`))
        return file ? new TextDecoder().decode(file) : undefined
      },
      ...(isPlan && { only: 'layout' as const }),
    }
    const { grown, problems, style, used } = await growScenery(scenery as unknown as Scenery, options)
    const lines = [...problems.map(({ message }) => message), ...styleLines(style)]
    if (!grown)
      throw new Error(`The scenery has errors and is not drawn:\n${lines.map((line) => `- ${line}`).join('\n')}`)
    return {
      grown,
      used: new Set(used ?? grown.houses.map(({ id }) => id)),
      seconds: (performance.now() - began) / 1000,
      warnings: lines,
    }
  }

  async look(look: Look, frame: Frame): Promise<Taken> {
    const wanted = wantedOf(look)
    const { grown, used, seconds, warnings } = await this.version(look, frame.all)
    if (wanted.view === 'alone') {
      const { piece, turn } = thingIn(grown, wanted)
      this.#things ??= new ThingStage()
      const picture = await this.#things.draw(piece.parts, turn, frame)
      return {
        picture,
        says: [...(piece.name ? [`${piece.name}, by itself`] : []), ...warnings.map((line) => `WARNING ${line}`)],
      }
    }
    const place = placeIn(grown, wanted)
    const key = this.#keyOf(look)
    const isFlat = wanted.view !== 'above' && wanted.view !== 'inside'
    const keys = frame.all.map((one) => this.#keyOf(one).replace(/^layout /, ''))
    const mine = keys.filter((one) => one === key.replace(/^layout /, ''))
    // Said once for each version: how it is laid out, and what it took to build it.
    const isFirst = JSON.stringify(frame.all.find((one) => this.#keyOf(one) === key)) === JSON.stringify(look)
    const says: string[] = []
    if (isFirst) says.push(measureLine(measureLayout(grown, used)))
    let picture: HTMLCanvasElement
    if (isFlat) {
      const { width, height } = frame
      const before = await this.#before(wanted.before, grown.seed)
      const extent = await this.#extent(look, frame)
      picture = drawMap(grown, extent, {
        width,
        height,
        ids: wanted.ids,
        used,
        isPlan: wanted.view === 'layout',
        before,
      })
      if (isFirst) says.push(`grew in ${Math.round(1000 * seconds)} ms`)
    } else {
      this.#stage ??= new PlaceStage()
      const built = await this.#stage.show(key, grown, wanted.time)
      const lookout = lookoutOf(grown, wanted, place, frame.width / frame.height)
      picture = this.#stage.draw(lookout, frame)
      const { triangles, calls } = this.#stage.drawn
      if (lookout.from && !wanted.from) says.push(`seen from the ${lookout.from}`)
      if (built !== undefined)
        says.push(
          `grew in ${seconds.toFixed(2)} s, built in ${built.toFixed(2)} s, ${Math.round(triangles / 1000)},000 triangles in ${calls} draw calls`,
        )
    }
    if (!isFirst) return { picture, says }
    says.push(...warnings.map((line) => `WARNING ${line}`))
    // Of one place all there is to know, of many only the numbers. What stands around the houses fills pages: with ids.
    if (mine.length === keys.length && wanted.view !== 'layout')
      says.push(...describeScenery(grown).split('\n').filter((line) => wanted.ids || !/^(Outside|Along the ways)/.test(line))) // prettier-ignore
    return { picture, says }
  }

  /** What `scripts/layouts.ts --keep` of formhouse has written, by seed. */
  async #before(name: string | undefined, seed: number): Promise<Before | undefined> {
    if (name === undefined) return undefined
    const file = await this.host.file(name)
    if (!file)
      throw new Error(
        `There is no file "${name}" beside the scenery: formhouse's scripts/layouts.ts --keep writes one.`,
      )
    try {
      return (JSON.parse(new TextDecoder().decode(file)) as Record<string, Before>)[seed]
    } catch {
      throw new Error(`"${name}" is not valid JSON: formhouse's scripts/layouts.ts --keep writes one.`)
    }
  }

  /** All whole maps of a sheet have one scale, so that two of them can be compared. */
  async #extent(look: Look, { all, width, height }: Frame): Promise<Extent> {
    const wanted = wantedOf(look)
    const { grown, used } = await this.version(look, all)
    if (wanted.focus !== undefined) {
      const half = (wanted.wide ?? 60) / 2
      return { at: placeIn(grown, wanted), half: [half, half] }
    }
    const scale = await (this.#sheetOf(all).scale ??= this.#scaleOf(all, { width, height }))
    return { at: extentOf(grown, used).at, half: [(scale * width) / 2, (scale * height) / 2] }
  }

  async #scaleOf(all: Look[], { width, height }: Pick<Frame, 'width' | 'height'>): Promise<number> {
    let scale = 0
    for (const one of all) {
      const { view, focus } = wantedOf(one)
      if ((view !== 'map' && view !== 'layout') || focus !== undefined) continue
      const { grown, used } = await this.version(one, all)
      const { half } = extentOf(grown, used)
      scale = Math.max(scale, (2 * half[0]) / width, (2 * half[1]) / height)
    }
    return scale
  }
}

/** The same whichever way it is written. */
const keyOf = (scenery: Data): string =>
  JSON.stringify(Object.entries({ seed: 1, ...scenery }).sort(([a], [b]) => (a < b ? -1 : 1)))
