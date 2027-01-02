/** The contact sheet: which pictures there are, where each is, and what is written under it. */
import type { Look } from './contract.js'
import type { Over } from './over.js'
import { ShotError } from './shot-error.js'

export interface Cell {
  look: Look
  label: string
  x: number
  y: number
}

/** What the page draws. */
export interface Plan {
  width: number
  height: number
  /** Of one picture. */
  size: { width: number; height: number }
  /** Height of the line under each picture; 0: none. */
  line: number
  background?: string
  /** A drawing that each picture is laid over. */
  over?: Over
  cells: Cell[]
}

export interface SheetWishes {
  views: Look[]
  rows: Look[]
  width: number
  height: number
  background?: string | undefined
  labels?: boolean | undefined
  across?: boolean | undefined
  wrap?: number | undefined
}

const LINE = 22
/** One row of views goes on in the next line here: a wider picture is made smaller before a model sees it. */
const WIDE = 2100
/** What a canvas holds in all browsers. */
const LONGEST = 16_384
const LARGEST = 100_000_000
/** Of one picture, in pixels: the least and the most. */
export const SIDE: [number, number] = [16, 8192]

type Size = { width: number; height: number }

/** `own` as far as nobody asked for something else, in its proportions and not beyond what a side may have. */
export function fitted({ width, height, free = [] }: Size & { free?: (keyof Size)[] }, own: Size | undefined): Size {
  if (
    !own ||
    !free.length ||
    !(Number.isFinite(own.width) && Number.isFinite(own.height) && own.width > 0 && own.height > 0)
  )
    return { width, height }
  const [least, most] = SIDE
  const scale = free.length > 1 ? 1 : free[0] === 'width' ? height / own.height : width / own.width
  const [short, long] = [Math.min(own.width, own.height), Math.max(own.width, own.height)]
  const fits = Math.min(most / long, Math.max(least / short, scale))
  const side = (of: number) => Math.min(most, Math.max(least, Math.round(of * fits)))
  const size = { width: side(own.width), height: side(own.height) }
  return free.length > 1 ? size : free[0] === 'width' ? { ...size, height } : { ...size, width }
}

/** A value as a label has it: `sit`, `at 0.5`, `grey`, `{to: [0,0,2]}`. */
function said(key: string, value: unknown): string {
  if (typeof value === 'string') return value
  if (value === true && key) return key
  const text = JSON.stringify(value)?.replaceAll('"', '') ?? ''
  return typeof value === 'number' ? `${key} ${text}` : text
}

/** Each with what makes it another one than the others. */
export function labelsOf(looks: Look[]): string[] {
  const keys = [...new Set(looks.flatMap((look) => Object.keys(look)))]
  const differ = keys.filter(
    (key) => key !== 'label' && new Set(looks.map((look) => JSON.stringify(look[key]))).size > 1,
  )
  return looks.map((look) => {
    if (typeof look.label === 'string') return look.label
    return (looks.length > 1 ? differ : keys)
      .flatMap((key) => (look[key] === undefined ? [] : said(key, look[key])))
      .join(' · ')
  })
}

/** A view as it was asked for: the word, or its fields. */
function viewLabel(look: Look): string {
  const { view, label, ...rest } = look
  if (typeof label === 'string') return label
  if (typeof view === 'string' && !Object.keys(rest).length) return view
  return Object.entries(look)
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : said('', value).trim()}`)
    .join(', ')
}

/** Rows of the scene (its people) times rows that were asked for (poses). */
export function rowsOf(scene: Look[], asked: Look[]): Look[] {
  const [of, by] = [labelsOf(scene), labelsOf(asked)]
  return scene.flatMap((one, i) =>
    asked.map((other, k) => ({
      ...one,
      ...other,
      label: [scene.length > 1 || asked.length < 2 ? of[i] : '', asked.length > 1 ? by[k] : '']
        .filter(Boolean)
        .join(' · '),
    })),
  )
}

/** What each cell shows, in their order: a row's views one after the other. */
export const looksOf = ({ views, rows }: Pick<SheetWishes, 'views' | 'rows'>): Look[] =>
  rows.flatMap(({ label: _, ...rest }) => views.map(({ label: __, ...view }) => ({ ...rest, ...view })))

export function planSheet({ views, rows, width, height, background, labels, across, wrap }: SheetWishes): Plan {
  if (!views.length || !rows.length) throw new ShotError('There is nothing to draw: at least one view and one row.')
  const many = views.length * rows.length > 1
  const line = (labels ?? many) ? LINE : 0
  const tall = height + line
  const named = views.map(viewLabel)
  // A single row has nothing beside it: a wrap can only mean its views.
  const alone = rows.length === 1 && wrap !== undefined
  const grid =
    across && !alone ? besides(rows.length, views.length, wrap) : below(rows.length, views.length, { width, wrap })
  const looks = looksOf({ views, rows })
  const cells = rows.flatMap(({ label: row }, r) =>
    views.map((_, v): Cell => {
      const [column, down] = grid.at(r, v)
      const label = [rows.length > 1 || views.length < 2 ? row : '', views.length > 1 || !row ? named[v] : '']
      return {
        look: looks[r * views.length + v]!,
        label: label.filter(Boolean).join(' · '),
        x: column * width,
        y: down * tall,
      }
    }),
  )
  const plan = { width: grid.columns * width, height: grid.rows * tall, size: { width, height }, line, cells }
  if (Math.max(plan.width, plan.height) > LONGEST || plan.width * plan.height > LARGEST) {
    throw new ShotError(
      `The sheet would be ${plan.width} x ${plan.height} pixels: ask for fewer views or rows, or for smaller pictures (width, height).`,
    )
  }
  return { ...plan, ...(background && { background }) }
}

interface Grid {
  columns: number
  rows: number
  at(row: number, view: number): [column: number, down: number]
}

/** A row for each, its views side by side; a single one goes on in the next line, after `wrap` of them. */
function below(rows: number, views: number, { width, wrap }: Pick<SheetWishes, 'width' | 'wrap'>): Grid {
  const columns = rows > 1 ? views : Math.min(views, Math.max(1, wrap ?? Math.floor(WIDE / width)))
  return {
    columns,
    rows: rows > 1 ? rows : Math.ceil(views / columns),
    at: (row, view) => [view % columns, row + Math.floor(view / columns)],
  }
}

/** Side by side, the views of each below it. */
function besides(rows: number, views: number, wrap = rows): Grid {
  const columns = Math.min(Math.max(1, wrap), rows)
  return {
    columns,
    rows: views * Math.ceil(rows / columns),
    at: (row, view) => [row % columns, Math.floor(row / columns) * views + view],
  }
}
