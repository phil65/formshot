/** The words of the command, read into a request. */
import { parseArgs } from 'node:util'
import { isMap, parseDocument } from 'yaml'
import type { Look } from './contract.js'
import { clipWished, filmFirst } from './film.js'
import { isRecord, isText, readText } from './read.js'
import { messageOf, ShotError } from './shot-error.js'
import type { ClipWish, Request } from './types.js'
import { clipFor } from './video.js'

const YES = { type: 'boolean' } as const
const WORD = { type: 'string' } as const
const WORDS = { type: 'string', multiple: true } as const
const OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  version: YES,
  json: YES,
  out: { type: 'string', short: 'o' },
  view: WORDS,
  size: WORD,
  kind: WORD,
  film: WORD,
  lib: WORD,
  root: WORD,
  'root-as': WORD,
  software: YES,
  daemon: YES,
  background: WORD,
  over: WORD,
  labels: YES,
  across: YES,
  wrap: WORD,
  row: WORDS,
  timeout: WORD,
  pose: WORDS,
  mood: WORDS,
  shading: WORDS,
  shape: WORDS,
  body: WORD,
  order: WORDS,
  at: WORDS,
  clip: WORD,
  fps: WORD,
} as const

export interface Command {
  request: Request
  out?: string
  json: boolean
  daemon: boolean
  help: boolean
  version: boolean
  /** Those only people know. */
  forPeople: string[]
}

/** At the commas, but not at those in braces or quotes. */
export function split(text: string): string[] {
  const parts = ['']
  let depth = 0
  let quote = ''
  for (const letter of text) {
    if (quote) quote = letter === quote ? '' : quote
    else if (letter === '"' || letter === "'") quote = letter
    else if ('{['.includes(letter)) depth++
    else if ('}]'.includes(letter)) depth--
    if (letter === ',' && depth === 0 && !quote) parts.push('')
    else parts[parts.length - 1] += letter
  }
  return parts.map((part) => part.trim()).filter(Boolean)
}

const all = (words: string[] | undefined): string[] => (words ?? []).flatMap(split)

function number(text: string, flag: string): number {
  const value = Number(text)
  if (text.trim() && Number.isFinite(value)) return value
  throw new ShotError(`--${flag} takes a number, not "${text}".`)
}

function sizeIn(text: string): Pick<Request, 'width' | 'height'> {
  const found = /^(\d+)[x×](\d+)$/i.exec(text.trim())
  if (!found) throw new ShotError(`--size is width x height in pixels, like 800x600, not "${text}".`)
  return { width: Number(found[1]), height: Number(found[2]) }
}

/** `0..3`, or only `3`. */
function clipIn(text: string | undefined, fps: string | undefined): ClipWish | undefined {
  const rate = fps === undefined ? undefined : { fps: number(fps, 'fps') }
  if (text === undefined) return rate
  const parts = text.split('..')
  if (parts.length > 2) throw new ShotError(`--clip takes the seconds from and to, like 0..3, not "${text}".`)
  const [from, to] = parts.length === 2 ? parts : ['0', text]
  return { from: number(from!, 'clip'), to: number(to!, 'clip'), ...rate }
}

/** `jaw_drop=0.6,lip_corner_puller_l`: one face; without a number it is 1. */
function shapesIn(text: string): Record<string, number> {
  return Object.fromEntries(
    split(text).map((pair) => {
      const [name = '', amount = '1'] = pair.split('=')
      return [name.trim(), number(amount, 'shape')]
    }),
  )
}

const inBraces = (text: string): unknown => readText(isText(text) ? text : `{${text}}`, `"${text}"`)

/** `sit` or `null`, where braces would make a field without a value of it. */
function isBare(text: string): boolean {
  const { contents } = parseDocument(`{${text}}`)
  return !isText(text) && isMap(contents) && contents.items.some(({ value }) => value === null)
}

function rowIn(text: string): Look {
  const value = inBraces(text)
  if (isRecord(value) && !isBare(text)) return value
  throw new ShotError(`--row takes an object like '{pose: sit}', not "${text}".`)
}

/** Every value of each with every value of the others. */
export function crossed(lists: Record<string, unknown[]>): Look[] {
  return Object.entries(lists)
    .filter(([, values]) => values.length)
    .reduce<Look[]>(
      (rows, [field, values]) => rows.flatMap((row) => values.map((value) => ({ ...row, [field]: value }))),
      [{}],
    )
}

export function readWords(args: string[]): Command {
  let parsed
  try {
    parsed = parseArgs({ args, allowPositionals: true, allowNegative: true, options: OPTIONS })
  } catch (error) {
    throw new ShotError(`${messageOf(error)}\n\`formshot --help\` lists what there is.`)
  }
  const { values, positionals } = parsed
  const { view, size, wrap, timeout, row, body, order, across } = values
  const orders = order?.map(inBraces)
  const at = all(values.at).map((text) => number(text, 'at'))
  const rows = crossed({
    ...{ pose: all(values.pose), mood: all(values.mood), shapes: (values.shape ?? []).map(shapesIn) },
    ...{ shading: all(values.shading), at },
  }).map((one) => (orders ? { ...one, orders } : one))
  const clip = clipIn(values.clip, values.fps)
  // Several people who move: a row for each, their seconds side by side.
  const moving = orders !== undefined && positionals.length > 1 && at.length > 0
  const request = filmFirst({
    what: positionals,
    ...(values.film !== undefined && { film: values.film }),
    ...(values.kind !== undefined && { kind: values.kind }),
    ...(view && { views: all(view).map((one) => (isText(one) ? (inBraces(one) as Look) : one)) }),
    rows: row ? row.flatMap((text) => rows.map((one) => ({ ...one, ...rowIn(text) }))) : rows,
    ...(clip && { clip }),
    ...(body !== undefined && { options: { body } }),
    ...(size !== undefined && sizeIn(size)),
    ...(values.background !== undefined && { background: values.background }),
    ...(values.over !== undefined && { over: values.over }),
    ...(values.labels !== undefined && { labels: values.labels }),
    ...(across !== undefined ? { across } : moving && { across: true }),
    ...(wrap !== undefined ? { wrap: number(wrap, 'wrap') } : moving && { wrap: at.length }),
    ...(values.lib !== undefined && { lib: values.lib }),
    ...(values.root !== undefined && { root: values.root }),
    ...(values['root-as'] !== undefined && { rootAs: values['root-as'] }),
    ...(values.software && { software: true }),
    ...(timeout !== undefined && { timeout: number(timeout, 'timeout') }),
  })
  const { out, json = false, daemon = true, help = false, version = false } = values
  const forPeople = (['pose', 'mood', 'shading', 'shape', 'body', 'order', 'at'] as const).filter(
    (flag) => values[flag] !== undefined,
  )
  const named = clipFor(out, clipWished(request))
  if (named) request.clip = named
  return { request, json, daemon, help, version, forPeople, ...(out !== undefined && { out }) }
}
