/** The plan of a place, north up: how it is laid out, without building it. */
import type { Grown, GrownHouse } from 'formhouse/scenery'
import { everything, type P2 } from './scenery-views.js'

/** What of the plan is to be seen: at least so far from its middle. */
export interface Extent {
  at: P2
  half: P2
}

/** What there was before a change. */
export interface Before {
  ways: { line: P2[] }[]
  plots: Box[]
}
/** What a layout of formhouse 0.29 keeps free. */
interface Reserved {
  open: { is: string; outline: P2[] }[]
  sites?: (Box & { is: string })[]
}

interface Drawn {
  width: number
  height: number
  ids: boolean
  /** The plots with a house. */
  used: ReadonlySet<string>
  /** Streets and plots alone, with the ends of the streets. */
  isPlan: boolean
  before: Before | undefined
}

const GROUNDS: Record<string, string> = { snow: '#eef1f4', beach: '#ecdcb0', desert: '#e6cf9c', city: '#d5d6d2' }
const MEADOW = '#cfe0b4'
const INK = '#3b3f45'
const FRONT = '#1d3fb8'
const OLD = '#d400a8b0'
/** Metres around the outermost houses. */
const MARGIN = 16
/** Metres from one line of equal height to the next. */
const STEPS = [1, 2, 5, 10]

type Pen = CanvasRenderingContext2D
type Box = { at: P2; rotation: number; half: P2 }

/** Around the houses, or in a layout around the plots that get one. */
export function extentOf(grown: Grown, used: ReadonlySet<string>): Extent {
  const [west, south, east, north] = grown.city?.bounds ?? []
  const points = [
    ...everything(grown),
    ...grown.plots.filter(({ id }) => used.has(id)).map(({ at }) => at),
    ...(west === undefined
      ? []
      : ([
          [west, south],
          [east, north],
        ] as [number, number][])),
  ]
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
  const [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return { at: [(a + b) / 2, (c + d) / 2], half: [(b - a) / 2 + MARGIN, (d - c) / 2 + MARGIN] }
}

export function drawMap(
  grown: Grown,
  { at, half }: Extent,
  { width, height, ids, used, isPlan, before }: Drawn,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const pen = canvas.getContext('2d')!
  /** Pixels a metre. */
  const scale = Math.min(width / 2 / half[0], height / 2 / half[1])
  const put = ([x, y]: P2): [number, number] => [width / 2 + (x - at[0]) * scale, height / 2 - (y - at[1]) * scale]
  const map = new Map2D(pen, put, scale)
  pen.fillStyle = grown.ground.color ?? GROUNDS[grown.ground.kind ?? 'meadow'] ?? MEADOW
  pen.fillRect(0, 0, width, height)
  const levels = heights(map, grown)
  for (const { strips: _, ...field } of grown.outside?.fields ?? []) map.box(field, '#dccf8a')
  for (const lot of grown.city?.outskirts?.lots ?? []) map.box(lot, lot.kind === 'parking' ? '#b9bbbd' : '#c3d6a4')
  for (const { outline, frozen } of grown.water?.waters ?? [])
    map.area(outline, frozen ? '#dcebf2' : '#8fbcdb', '#5f93b8')
  // A city is paved between its blocks: its ways are what is left of that.
  const lanes = [...grown.ways, ...(grown.city?.outskirts?.lanes ?? [])]
  for (const { line, wide } of lanes) map.line(line, wide + 1, '#a59f92')
  for (const { line, wide } of lanes) map.line(line, wide, '#f4efe2')
  for (const block of grown.city?.blocks ?? []) map.box(block, block.is === 'park' ? '#b5d394' : '#e4e1da', '#a59f92')
  map.area(grown.square, '#e9dcc0', '#a59f92')
  const { open = [], sites = [] } = (grown as { layout?: Reserved }).layout ?? {}
  for (const { is, outline } of open.slice(1)) map.area(outline, is === 'green' ? '#b5d394' : '#e9dcc0', '#a59f92')
  for (const site of sites) map.box(site, '#b99ac2', INK)
  for (const deck of [...(grown.water?.bridges ?? []), ...(grown.water?.jetties ?? [])]) map.box(deck, '#a9845b', INK)
  for (const plot of grown.plots) {
    const isUsed = used.has(plot.id)
    map.box(plot, isPlan && isUsed ? '#e3a08a' : undefined, isUsed ? '#8c8a7c88' : '#8c8a7c', !isUsed)
    if (isPlan) map.front(plot)
  }
  for (const { at: middle, size, kind } of grown.trees) map.dot(middle, kind === 'shrub' ? 0.6 : 2 * size, '#5f8f4a99')
  // Bridges and jetties are things, too.
  const decks = new Set([...(grown.water?.bridges ?? []), ...(grown.water?.jetties ?? [])].map(({ id }) => id))
  const things = scale > 2 ? (grown.outside?.things ?? []) : []
  for (const thing of things) if (!decks.has(thing.id)) map.box(thing, '#8a8fa0')
  const tall = Math.max(1, ...grown.houses.map(({ house }) => house.floors.length))
  for (const house of grown.city?.outskirts?.houses ?? []) map.house(house, '#c9b7a2')
  for (const house of grown.houses) map.house(house, shade(house.house.floors.length / tall))
  // Where a street ends: at another one, or a little beside it?
  if (isPlan)
    for (const { line } of grown.ways) {
      map.line(line, 0, '#3b3f4566')
      for (const end of [line[0]!, line.at(-1)!]) map.dot(end, 1, INK)
    }
  for (const { line } of before?.ways ?? []) map.line(line, 0.8, OLD)
  for (const plot of before?.plots ?? []) map.box(plot, undefined, OLD)
  names(map, grown, ids)
  for (const { is, at: middle } of sites) map.text(is, middle, 11)
  bar(pen, scale, width, height)
  if (levels) written(pen, levels, 10, height - 15)
  return canvas
}

/** The more storeys the darker. */
const shade = (share: number) => `hsl(14 ${45 + 10 * share}% ${72 - 34 * share}%)`

/** Draws in metres. */
class Map2D {
  constructor(
    readonly pen: Pen,
    readonly put: (point: P2) => [number, number],
    readonly scale: number,
  ) {}

  #way(points: readonly P2[]): void {
    this.pen.beginPath()
    for (const point of points) this.pen.lineTo(...this.put(point))
  }

  line(points: readonly P2[], wide: number, color: string): void {
    this.#way(points)
    Object.assign(this.pen, { lineWidth: Math.max(0.7, wide * this.scale), strokeStyle: color, lineJoin: 'round' })
    this.pen.stroke()
  }

  area(points: readonly P2[], fill: string | undefined, edge?: string, dashed = false): void {
    this.#way(points)
    this.pen.closePath()
    if (fill) {
      this.pen.fillStyle = fill
      this.pen.fill()
    }
    if (!edge) return
    this.pen.setLineDash(dashed ? [3, 3] : [])
    Object.assign(this.pen, { lineWidth: 0.8, strokeStyle: edge })
    this.pen.stroke()
    this.pen.setLineDash([])
  }

  box({ at, rotation, half: [a, b] }: Box, fill: string | undefined, edge?: string, dashed?: boolean): void {
    const out = turned(at, rotation)
    this.area([out([-a, -b]), out([a, -b]), out([a, b]), out([-a, b])], fill, edge, dashed)
  }

  dot(point: P2, radius: number, color: string): void {
    this.pen.beginPath()
    this.pen.arc(...this.put(point), Math.max(0.8, radius * this.scale), 0, 2 * Math.PI)
    this.pen.fillStyle = color
    this.pen.fill()
  }

  /** Its roofs with their ridges, and a thick line where its front is. */
  house({ at, rotation, half, house, walls }: GrownHouse, fill: string): void {
    const out = turned(at, rotation)
    const middle: P2 = [(walls[0] + walls[2]) / 2, (walls[1] + walls[3]) / 2]
    const here = ([x, y]: P2) => out([x - middle[0], y - middle[1]])
    if (!house.roofs.length) this.box({ at, rotation, half }, fill, INK)
    for (const { rect, type, ridge } of house.roofs) {
      const [w, s, e, n] = rect
      this.area([here([w, s]), here([e, s]), here([e, n]), here([w, n])], fill, INK)
      if (type === 'flat') continue
      const along = ridge ? ridge === 'x' : e - w > n - s
      const [x, y] = [(w + e) / 2, (s + n) / 2]
      this.line(along ? [here([w, y]), here([e, y])] : [here([x, s]), here([x, n])], 0, '#3b3f4588')
    }
    this.front({ at, rotation, half })
  }

  front({ at, rotation, half: [a, b] }: Box): void {
    const out = turned(at, rotation)
    this.line([out([-a, -b]), out([a, -b])], 0.6, FRONT)
  }

  text(words: string, point: P2, size: number, turn = 0): void {
    const { pen } = this
    pen.save()
    pen.translate(...this.put(point))
    pen.rotate(turn)
    Object.assign(pen, { font: `${size}px sans-serif`, textAlign: 'center', textBaseline: 'middle' })
    Object.assign(pen, { strokeStyle: '#ffffffd0', lineWidth: 3, fillStyle: INK })
    pen.strokeText(words, 0, 0)
    pen.fillText(words, 0, 0)
    pen.restore()
  }
}

function turned([x, y]: P2, rotation: number): (point: P2) => P2 {
  const turn = (rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  return ([a, b]) => [x + a * cos - b * sin, y + a * sin + b * cos]
}

/** Lines of equal height, every so many metres that there are at most some ten; and in words what they are. */
function heights({ pen, put }: Map2D, { ground: { size, count, heights: all } }: Grown): string | undefined {
  const [low, high] = [Math.min(...all), Math.max(...all)]
  if (high - low < 0.5) return undefined
  const step = STEPS.find((one) => (high - low) / one <= 10) ?? 20
  const at = (i: number, j: number) => all[j * (count + 1) + i]!
  const point = (i: number, j: number): P2 => [(i / count - 0.5) * size, (j / count - 0.5) * size]
  pen.beginPath()
  for (let level = Math.ceil(low / step) * step; level <= high; level += step) {
    for (let j = 0; j < count; j++)
      for (let i = 0; i < count; i++) {
        const corners = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ] as const
        const cuts = corners.flatMap((a, k) => {
          const b = corners[(k + 1) % 4]!
          const [from, to] = [at(...a), at(...b)]
          if (from < level === to < level) return []
          const share = (level - from) / (to - from)
          return [put(point(a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share))]
        })
        for (let k = 0; k + 1 < cuts.length; k += 2) {
          pen.moveTo(...cuts[k]!)
          pen.lineTo(...cuts[k + 1]!)
        }
      }
  }
  Object.assign(pen, { strokeStyle: '#7c6a4855', lineWidth: 1 })
  pen.stroke()
  return `heights ${low.toFixed(0)} to ${high.toFixed(0)} m, a line each ${step} m`
}

function written(pen: Pen, words: string, x: number, y: number): void {
  Object.assign(pen, { font: '11px sans-serif', textAlign: 'left', textBaseline: 'middle', lineWidth: 3 })
  Object.assign(pen, { strokeStyle: '#ffffffd0', fillStyle: INK })
  pen.strokeText(words, x, y)
  pen.fillText(words, x, y)
}

/** The names of the ways where there is room, and what a change can name if somebody asks for that. */
function names(map: Map2D, grown: Grown, ids: boolean): void {
  if (ids) for (const { id, at } of grown.plots) map.text(map.scale > 5 ? id : shortOf(id, grown), at, 9)
  if (!ids && map.scale < 1.2) return
  for (const { id, name, line } of grown.ways) {
    const last = line.length - 1
    const i = Math.min(last - 1, Math.floor(last * (grown.city ? 0.5 : 0.35)))
    if (i < 0) continue
    const [[a, b], [c, d]] = [map.put(line[i]!), map.put(line[i + 1]!)]
    const turn = Math.atan((d - b) / (c - a || 1e-6))
    map.text(ids ? id : name, line[i]!, 11, turn)
  }
}

/** `l3` beside the name of its way is enough. */
const shortOf = (id: string, { ways }: Grown) =>
  ways.reduce((text, way) => (id.startsWith(`${way.id}-`) ? id.slice(way.id.length + 1) : text), id)

/** How long some round number of metres is. */
function bar(pen: Pen, scale: number, width: number, height: number): void {
  const metres = [200, 100, 50, 20, 10, 5, 2, 1].find((one) => one * scale < width * 0.3) ?? 1
  const [right, y] = [width - 10, height - 10]
  Object.assign(pen, { strokeStyle: INK, lineWidth: 2, fillStyle: INK, font: '11px sans-serif', textAlign: 'right' })
  pen.beginPath()
  pen.moveTo(right - metres * scale, y)
  pen.lineTo(right, y)
  pen.stroke()
  pen.fillText(`${metres} m`, right, y - 5)
}
