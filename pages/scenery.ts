/**
 * A whole place (`village.scenery.yaml`): formhouse grows it here from its file. Rows are other versions of it, another seed
 * above all, and it is seen as a map, from above, or from where somebody stands in it.
 */
import type { FileContent } from 'formhouse'
import { describeScenery, type Grown, growScenery, type Scenery, SceneryMemory, styleLines } from 'formhouse/scenery'
import type { Build, Frame, Host, Look, Taken } from '../src/contract.js'
import { drawMap, type Extent, extentOf } from './scenery-map.js'
import { PlaceStage } from './scenery-stage.js'
import { lookoutOf, placeIn, VIEW_FIELDS, wantedOf } from './scenery-views.js'

/** So many versions stay grown for the next look, or all of a larger sheet. */
const KEPT = 24
/** One of them says how a place is laid out: a row that brings another one has no use for the one of the file. */
const LAYOUTS = ['village', 'city']

type Data = Record<string, unknown>
interface Version {
  grown: Grown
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

const count = (list: unknown[], one: string) => `${list.length} ${one}${list.length === 1 ? '' : 's'}`

export const build: Build = async (input, host) => {
  if (!isRecord(input)) throw new Error('A scenery is an object: {style: fachwerk, village: {houses: 40}}.')
  const places = new Places(input, host)
  const { grown, warnings } = await places.version({})
  return {
    look: (look, frame) => places.look(look, frame),
    says: describeScenery(grown).split('\n'),
    warnings,
  }
}

class Places {
  #grown = new Map<string, Promise<Version>>()
  #memory = new SceneryMemory()
  /** Only there once somebody wants more than a map. */
  #stage: PlaceStage | undefined

  constructor(
    private readonly file: Data,
    private readonly host: Host,
  ) {}

  version(look: Look): Promise<Version> {
    const scenery = versionOf(this.file, look)
    const key = keyOf(scenery)
    const version = this.#grown.get(key) ?? this.#grow(scenery)
    this.#grown.delete(key)
    this.#grown.set(key, version)
    version.catch(() => this.#grown.delete(key))
    if (this.#grown.size > KEPT) this.#grown.delete(this.#grown.keys().next().value!)
    return version
  }

  async #grow(scenery: Data): Promise<Version> {
    const read = async (name: string): Promise<FileContent> =>
      (await this.host.file(name)) ?? new Error(`there is no file "${name}" beside the scenery`)
    const began = performance.now()
    const { grown, problems, style } = await growScenery(scenery as unknown as Scenery, {
      read,
      memory: this.#memory,
      // By the name of its file, with or without its ending.
      styleOf: async (name) => {
        const file = (await this.host.file(name)) ?? (await this.host.file(`${name}.style.ts`))
        return file ? new TextDecoder().decode(file) : undefined
      },
    })
    const lines = [...problems.map(({ message }) => message), ...styleLines(style)]
    if (!grown)
      throw new Error(`The scenery has errors and is not drawn:\n${lines.map((line) => `- ${line}`).join('\n')}`)
    return { grown, seconds: (performance.now() - began) / 1000, warnings: lines }
  }

  async look(look: Look, frame: Frame): Promise<Taken> {
    const wanted = wantedOf(look)
    const { grown, seconds, warnings } = await this.version(look)
    const place = placeIn(grown, wanted)
    const key = keyOf(versionOf(this.file, look))
    const isMap = wanted.view === 'map'
    // Said once for each version, of the map and of the place that is built.
    const first = frame.all.find(
      (one) => keyOf(versionOf(this.file, one)) === key && (wantedOf(one).view === 'map') === isMap,
    )
    const says = [`${count(grown.houses, 'house')} on ${count(grown.plots, 'plot')}, ${count(grown.ways, 'way')}`]
    let picture: HTMLCanvasElement
    if (isMap) {
      const { width, height } = frame
      picture = drawMap(grown, await this.#extent(look, frame), { width, height, ids: wanted.ids })
      says.push(`grown in ${seconds.toFixed(2)} s`)
    } else {
      this.#stage ??= new PlaceStage()
      const built = await this.#stage.show(key, grown, wanted.time)
      picture = this.#stage.draw(lookoutOf(grown, wanted, place, frame.width / frame.height), frame)
      const { triangles, calls } = this.#stage.drawn
      says.push(
        `grown in ${seconds.toFixed(2)} s, built in ${built.toFixed(2)} s`,
        `${Math.round(triangles / 1000)},000 triangles in ${calls} draw calls`,
      )
    }
    // What is wrong with the version of the file itself is said once for all.
    const own = JSON.stringify(look) === JSON.stringify(first)
    const usual = (await this.version({})).warnings
    const news = own ? warnings.filter((line) => !usual.includes(line)).map((line) => `WARNING ${line}`) : []
    return { picture, says: [...(own ? says : []), ...news] }
  }

  /** All whole maps of a sheet have one scale, so that two of them can be compared. */
  async #extent(look: Look, { all }: Frame): Promise<Extent> {
    const mine = await this.#mapped(look)
    if (wantedOf(look).focus !== undefined) return mine
    let half = 0
    for (const one of all) {
      const wanted = wantedOf(one)
      if (wanted.view !== 'map' || wanted.focus !== undefined) continue
      const { half: other } = await this.#mapped(one)
      half = Math.max(half, ...other)
    }
    const share = half / Math.max(...mine.half)
    // Each as it lies, only not larger than the largest.
    return { ...mine, half: [mine.half[0] * share, mine.half[1] * share] }
  }

  async #mapped(look: Look): Promise<Extent> {
    const { grown } = await this.version(look)
    const wanted = wantedOf(look)
    if (wanted.focus === undefined) return extentOf(grown)
    const wide = (wanted.wide ?? 60) / 2
    return { at: placeIn(grown, wanted), half: [wide, wide] }
  }
}

/** The same whichever way it is written. */
const keyOf = (scenery: Data): string =>
  JSON.stringify(Object.entries({ seed: 1, ...scenery }).sort(([a], [b]) => (a < b ? -1 : 1)))
