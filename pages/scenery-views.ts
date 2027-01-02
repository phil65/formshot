/** Where one looks at a place from. Points are the plan's: x east, y north, z up, in metres. */
import { closest, pointInPolygon } from 'formhouse'
import { type Grown, type GrownHouse, heightAt, type Way } from 'formhouse/scenery'
import type { Look } from '../src/contract.js'

export type P2 = readonly [number, number]
export type P3 = readonly [number, number, number]
export interface Lookout {
  at: P3
  to: P3
  /** Degrees from the lower to the upper edge. */
  lens: number
  /** The side it is seen from above. */
  from?: string
}
export type Time = 'day' | 'evening' | 'night'

/** What is asked for of a picture; all else in a look is what is different in the place. */
export interface Wanted {
  view: 'map' | 'layout' | 'above' | 'inside' | 'alone'
  from?: string | undefined
  /** An id, or a point. */
  focus?: string | P2 | undefined
  eyes?: string | P2 | undefined
  high?: number | undefined
  /** On a way: so far from its beginning. */
  metres?: number | undefined
  wide?: number | undefined
  ids: boolean
  time: Time
  /** The file with what was there before. */
  before?: string | undefined
}

export const VIEW_FIELDS = ['view', 'from', 'focus', 'eyes', 'high', 'wide', 'ids', 'time', 'before', 'alone']
const SIDES: Record<string, P2> = {
  south: [0, -1],
  'south-west': [-Math.SQRT1_2, -Math.SQRT1_2],
  'south-east': [Math.SQRT1_2, -Math.SQRT1_2],
  west: [-1, 0],
  east: [1, 0],
  'north-west': [-Math.SQRT1_2, Math.SQRT1_2],
  'north-east': [Math.SQRT1_2, Math.SQRT1_2],
  north: [0, 1],
}
const TIMES = ['day', 'evening', 'night']
const HOW = `A view of a scenery is "map", "layout", "above", a side to look from (${Object.keys(SIDES).join(', ')}), "square", the id of a way, a plot or a thing, one of these from a side ("way-1@south"), a way at so many metres ("way-1:40"), or an object {view, focus, from, wide, eyes, high, ids, time, before, alone}.`

/** The height of a person's eyes. */
const EYE = 1.8
/** What a house needs around the middle of its plot, and above the ground. */
const HALF_HOUSE = 8
const TALL = 11
/** How steeply one looks down at a place: over the roofs, into the ways. */
const DOWN = (36 * Math.PI) / 180

const isPoint = (value: unknown): value is P2 =>
  Array.isArray(value) && value.length === 2 && value.every((one) => Number.isFinite(one))

function spot(value: unknown, field: string): string | P2 | undefined {
  if (value === undefined || isPoint(value) || (typeof value === 'string' && value)) return value as string | P2
  throw new Error(`${field} is an id, or a point [east, north] in metres, not ${JSON.stringify(value)}.`)
}

function metres(value: unknown, field: string): number | undefined {
  if (value === undefined || (typeof value === 'number' && Number.isFinite(value) && value > 0))
    return value as number | undefined
  throw new Error(`${field} is a number of metres above 0, not ${JSON.stringify(value)}.`)
}

function side(value: unknown): string | undefined {
  if (value === undefined) return undefined
  const name = String(value).trim().toLowerCase()
  if (name in SIDES) return name
  throw new Error(`"from" is one of ${Object.keys(SIDES).join(', ')}, not ${JSON.stringify(value)}.`)
}

export function wantedOf(look: Look): Wanted {
  const { view = 'above', ids = false, time = 'day' } = look
  if (!TIMES.includes(String(time))) throw new Error(`time is ${TIMES.join(', ')}, not ${JSON.stringify(time)}.`)
  const wanted = {
    ...{ from: side(look.from), focus: spot(look.focus, 'focus'), eyes: spot(look.eyes, 'eyes') },
    ...{ high: metres(look.high, 'high'), wide: metres(look.wide, 'wide') },
    ...{ ids: ids === true, time: time as Time },
    before: typeof look.before === 'string' ? look.before : undefined,
  }
  if (typeof view !== 'string') throw new Error(HOW)
  const [spotted = '', from] = view.split('@').map((one) => one.trim())
  const [, what = '', at] = /^(.*?)(?::(\d+(?:\.\d+)?))?$/.exec(spotted)!
  const name = what.toLowerCase()
  const given = { ...wanted, from: side(from) ?? wanted.from, metres: at === undefined ? undefined : Number(at) }
  if (look.alone === true) return { ...given, view: 'alone', focus: given.focus ?? what }
  // So many metres of what, if nobody says it: of the middle.
  const near = { ...given, focus: given.focus ?? (given.wide === undefined ? undefined : ([0, 0] as P2)) }
  if (name === 'map' || name === 'layout') return { ...near, view: name }
  // As if one stood there, whatever its id: a street may be called North.
  if (given.eyes !== undefined || (name === 'inside' && given.focus !== undefined)) return { ...given, view: 'inside' }
  if (['', 'above', 'outside'].includes(name)) return { ...near, view: 'above' }
  if (name in SIDES) return { ...near, view: 'above', from: name }
  return { ...given, view: given.from || given.wide ? 'above' : 'inside', focus: given.focus ?? what }
}

/** What stands outside, by its id, and how far around it one stands: 0 before its front, which is in the south. */
export function thingIn(grown: Grown, { focus, from }: Wanted) {
  const { things = [], pieces = {} } = grown.outside ?? {}
  const thing = things.find(({ id }) => id === focus)
  if (!thing) {
    const near = closest(String(focus), things.map(({ id }) => id)) // prettier-ignore
    throw new Error(
      `Only something that stands outside can be alone in the picture, like {focus: ${things[0]?.id ?? 'fountain'}, alone: true}, and "${String(focus)}" does not${near.length ? `; did you mean ${near.join(' or ')}?` : '.'}`,
    )
  }
  const [east, north] = from ? SIDES[from]! : [1, -1.4]
  return { piece: pieces[thing.piece]!, turn: (Math.atan2(east, -north) * 180) / Math.PI }
}

/** Where something is, by its id. */
function find(grown: Grown, id: string): P2 {
  if (id === 'square') return [0, 0]
  const boxes = [grown.houses, grown.plots, grown.outside?.things ?? [], grown.city?.blocks ?? []]
  for (const list of boxes) {
    const found = (list as { id?: string; at: P2 }[]).find((one) => one.id === id)
    if (found) return found.at
  }
  const way = wayOf(grown, id)
  if (way) return way.line[Math.floor(way.line.length / 2)]!
  const water = grown.water?.waters.find((one) => one.id === id)
  if (water) return water.line?.[Math.floor(water.line.length / 2)] ?? middleOf(water.outline)
  const ways = grown.ways.map((one) => one.id)
  const near = closest(id, [...ways, ...boxes.flatMap((list) => (list as { id?: string }[]).flatMap((one) => one.id ?? []))]) // prettier-ignore
  if (near.length) throw new Error(`There is no "${id}" in this place; did you mean ${near.join(' or ')}?`)
  throw new Error(`There is no "${id}" in this place. Its ways: ${ways.join(', ') || 'none'}. ${HOW}`)
}

const wayOf = (grown: Grown, id: string) => grown.ways.find((one) => one.id === id)
const middleOf = (points: readonly P2[]): P2 => [
  points.reduce((sum, [x]) => sum + x, 0) / points.length,
  points.reduce((sum, [, y]) => sum + y, 0) / points.length,
]

export function placeIn(grown: Grown, { focus }: Wanted): P2 {
  if (focus === undefined) return [0, 0]
  return typeof focus === 'string' ? find(grown, focus) : focus
}

const over = (grown: Grown, [x, y]: P2, up: number): P3 => [x, y, heightAt(grown, [x, y]) + up]

export function lookoutOf(grown: Grown, wanted: Wanted, place: P2, aspect: number): Lookout {
  const { view, focus, eyes, high, wide, from, metres } = wanted
  if (view === 'above') {
    const spots = focus === undefined ? everything(grown) : around(place, (wide ?? 60) / 2)
    return fromAbove(grown, spots, aspect, from, focus !== undefined)
  }
  if (eyes !== undefined) {
    const at = typeof eyes === 'string' ? find(grown, eyes) : eyes
    return { at: over(grown, at, high ?? EYE), to: over(grown, place, 3), lens: 50 }
  }
  if (focus === 'square') return onSquare(grown, high)
  const way = typeof focus === 'string' ? wayOf(grown, focus) : undefined
  if (way && (metres !== undefined || isStreet(way))) return walking(grown, way, metres, high)
  if (way) return along(grown, way.line, high)
  const house = grown.houses.find(({ id }) => id === focus)
  if (house) return before(grown, house, high)
  return { at: over(grown, [place[0] + 6, place[1] - 14], high ?? 3), to: over(grown, place, 2), lens: 50 }
}

const around = ([x, y]: P2, half: number): P2[] =>
  [-half, half].flatMap((dx) => [-half, half].map((dy): P2 => [x + dx, y + dy]))

/** Where houses stand, and the square. */
export const everything = (grown: Grown): P2[] => [...grown.square, ...grown.houses.map(({ at }) => at)]

/** All `spots` in one picture, from a side, else from the one where that needs the least distance. */
function fromAbove(grown: Grown, spots: P2[], aspect: number, from: string | undefined, exact: boolean): Lookout {
  const lens = 34
  const tall = Math.tan((lens * Math.PI) / 360)
  const [xs, ys] = [spots.map(([x]) => x), spots.map(([, y]) => y)]
  const middle: P2 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  const ground = heightAt(grown, [...middle])
  const tops = new Map(grown.houses.map((house) => [house.at.join(), topOf(house)]))
  // The haze begins there: a margin that no house needs is no loss.
  const widest = Math.max(HALF_HOUSE, ...grown.houses.map(({ half }) => 1.2 * Math.max(...half)))
  const room = exact ? 0 : widest
  const corners = spots.flatMap(([x, y]) => {
    const low = heightAt(grown, [x, y]) - ground
    const top = low + (exact ? 0 : Math.max(TALL, tops.get([x, y].join()) ?? 0))
    return around([x - middle[0], y - middle[1]], room).flatMap(([a, b]) => [low, top].map((up): P3 => [a, b, up]))
  })
  const [cos, sin] = [Math.cos(DOWN), Math.sin(DOWN)]
  const looks = (from ? [from] : Object.keys(SIDES)).map((name) => {
    const [sx, sy] = SIDES[name]!
    const far = Math.max(
      ...corners.map(([x, y, z]) => {
        const near = (x * sx + y * sy) * cos + z * sin
        const right = y * sx - x * sy
        const up = z * cos - (x * sx + y * sy) * sin
        return near + Math.max(Math.abs(right) / (tall * aspect), Math.abs(up) / tall)
      }),
    )
    return { from: name, far, way: [sx * cos, sy * cos, sin] as const }
  })
  const { from: best, far, way } = looks.reduce((a, b) => (b.far < a.far * 0.97 ? b : a))
  return {
    at: [middle[0] + way[0] * far, middle[1] + way[1] * far, ground + way[2] * far],
    to: [...middle, ground],
    lens,
    from: best,
  }
}

/** The highest edge of its roofs above its ground, roughly. */
function topOf({ house }: GrownHouse): number {
  const tops = house.roofs.map(({ rect, eaves, pitch, type }) => {
    const across = Math.min(rect[2] - rect[0], rect[3] - rect[1])
    return type === 'flat' ? eaves : eaves + (Math.tan((pitch * Math.PI) / 180) * across) / 2
  })
  return Math.max(3, ...tops)
}

/** On the square, towards where the first way leaves it; in a city towards a corner. */
function onSquare(grown: Grown, high = EYE): Lookout {
  const line = grown.ways[0]?.line
  const [x, y] = grown.city || !line ? [24, 14] : line[1]!
  const far = Math.sqrt(x * x + y * y) || 1
  const spot = (metres: number): P2 => [(-x / far) * metres, (-y / far) * metres]
  // Up to its edge: beyond a small one there may be a wall, or a higher terrace.
  let back = 14
  while (back > 4 && !pointInPolygon([...spot(back + 1)], grown.square)) back -= 0.5
  return {
    at: over(grown, spot(back), high),
    // A little beside the way: the linden stands in the middle.
    to: over(grown, [x * 0.8 + y * 0.25, y * 0.8 - x * 0.25], 3.2),
    lens: 50,
  }
}

/** In a net of streets, not one that goes out of a village. */
const isStreet = (way: Way) => 'is' in way

/** On a way, looking along it towards the square: at so many metres, else where its houses end. */
function walking(grown: Grown, { id, line }: Way, metres: number | undefined, high = EYE): Lookout {
  const homes = grown.plots.filter((plot) => plot.way === id && grown.houses.some((house) => house.id === plot.id))
  const spots: { at: P2; metres: number }[] = []
  let sum = 0
  for (const [i, b] of line.entries()) {
    const a = line[i - 1] ?? b
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    for (let m = 0; m < long; m++) {
      spots.push({ at: [a[0] + ((b[0] - a[0]) * m) / long, a[1] + ((b[1] - a[1]) * m) / long], metres: sum + m })
    }
    sum += long
  }
  spots.push({ at: line.at(-1)!, metres: sum })
  if (metres !== undefined && metres > sum) throw new Error(`"${id}" is only ${Math.floor(sum)} m long.`)
  const fromSquare = ({ at }: { at: P2 }) => Math.hypot(...at)
  const lived = spots.filter(({ at }) => homes.some((home) => Math.hypot(home.at[0] - at[0], home.at[1] - at[1]) < 14))
  const isInwards = fromSquare(spots.at(-1)!) < fromSquare(spots[0]!)
  const own = lived.length ? lived : spots
  const start = metres ?? (isInwards ? own[0]! : own.at(-1)!).metres
  // At its last metres one looks back.
  const ahead = isInwards ? 24 : -24
  const goal = start + ahead / 2 > sum || start + ahead / 2 < 0 ? start - ahead : start + ahead
  const spot = (wanted: number) => spots.findLast((one) => one.metres <= wanted)?.at ?? line[0]!
  return { at: over(grown, spot(start), high), to: over(grown, spot(goal), 2.6), lens: 60 }
}

/** On a way behind its first houses, outwards; one that crosses a city from where its houses begin. */
function along(grown: Grown, whole: P2[], high = EYE): Lookout {
  const [west, south, east, north] = grown.city?.bounds ?? [-Infinity, -Infinity, Infinity, Infinity]
  const inside = whole.filter(([x, y]) => x >= west && x <= east && y >= south && y <= north)
  const line = inside.length ? inside : whole
  const last = line.length - 1
  const [near, far] = grown.city ? [0, 6] : [Math.min(7, Math.max(0, last - 1)), 13]
  return { at: over(grown, line[near]!, high), to: over(grown, line[Math.min(far, last)]!, 2.6), lens: 50 }
}

/** Before its front, a little from the side: nearer and with a wider lens where another house stands across the way. */
function before(grown: Grown, house: GrownHouse, high = 2.6): Lookout {
  const { at, half, rotation, height } = house
  const top = Math.max(6, topOf(house)) + 0.6
  const turn = (rotation * Math.PI) / 180
  const out = ([x, y]: P2): P2 => [
    at[0] + x * Math.cos(turn) - y * Math.sin(turn),
    at[1] + x * Math.sin(turn) + y * Math.cos(turn),
  ]
  const reach = Math.max(top, half[0] * 1.6) / 2
  const full = half[1] + reach / Math.tan((20 * Math.PI) / 180) + 3
  const all = [...grown.houses, ...(grown.city?.outskirts?.houses ?? [])]
  const others = all.filter(({ id }) => id !== house.id)
  let far = half[1] + 3
  while (far < full && !others.some((one) => isAt(one, out([(far + 1) * 0.32, -(far + 1) * 0.95]), 2))) far++
  const lens = (Math.atan(reach / Math.max(1, Math.min(far, full) - half[1] - 3 + 1)) * 360) / Math.PI
  return {
    at: over(grown, out([far * 0.32, -far * 0.95]), high),
    to: [at[0], at[1], height + top * 0.48],
    lens: Math.min(90, Math.max(40, lens)),
  }
}

/** Whether a point is less than `margin` away from the walls. */
function isAt({ at, half, rotation }: GrownHouse, [x, y]: P2, margin: number): boolean {
  const turn = (rotation * Math.PI) / 180
  const [cos, sin, dx, dy] = [Math.cos(turn), Math.sin(turn), x - at[0], y - at[1]]
  return Math.abs(dx * cos + dy * sin) < half[0] + margin && Math.abs(dy * cos - dx * sin) < half[1] + margin
}
