/**
 * The kinds of things formshot can draw. What a kind is, how it is built and from where it is seen is in its page entry
 * (`pages/`); here is only how to know one by its file, and which words of the command it takes.
 */
import { join } from 'node:path'
import { PAGES } from './root.js'

export interface Kind {
  name: string
  /** Of one picture. */
  width: number
  height: number
  /** Without one, the file itself is the entry. */
  entry?: string
  /** A film can be one of its looks. */
  films: boolean
  /** Several of them can be in one picture. */
  several: boolean
  /** Its page can know when it is over, so a clip needs no seconds. */
  ends: boolean
  /** Its files are read in the page: the input is `{ name, text }`, as it is for anything that begins with `<`. */
  source: boolean
  file: RegExp
  /** Whether data without such a name are one. */
  holds(data: Record<string, unknown>): boolean
}

/** SVG or HTML, and not YAML or JSON. */
export const isMarkup = (text: string): boolean => /^\s*</.test(text)

const has = (data: Record<string, unknown>, ...fields: string[]) => fields.some((field) => Object.hasOwn(data, field))

export const KINDS: readonly Kind[] = [
  {
    ...{ name: 'house', width: 1024, height: 768, entry: join(PAGES, 'house.ts') },
    ...{ several: false, films: true, ends: false, source: false },
    file: /\.(house\.(json|ya?ml)|haus)$/i,
    holds: (data) => has(data, 'floors', 'roofs', 'housewizard'),
  },
  {
    // Before the people: they have a seed and a style, too.
    ...{ name: 'scenery', width: 1024, height: 768, entry: join(PAGES, 'scenery.ts') },
    ...{ several: false, films: false, ends: false, source: false },
    file: /\.scenery\.(json|ya?ml)$/i,
    holds: (data) => has(data, 'village', 'city'),
  },
  {
    ...{ name: 'person', width: 400, height: 640, entry: join(PAGES, 'person.ts') },
    ...{ several: true, films: false, ends: false, source: false },
    file: /\.person\.(json|ya?ml)$/i,
    holds: (data) => has(data, 'body', 'face', 'wear', 'hair', 'skin', 'style', 'manner', 'seed', 'look'),
  },
  {
    ...{ name: 'svg', width: 1024, height: 768, entry: join(PAGES, 'svg.ts') },
    ...{ several: false, films: false, ends: true, source: true },
    file: /\.(svg|html?)$/i,
    holds: ({ text }) => typeof text === 'string' && isMarkup(text),
  },
  {
    // Before the pages, like the next one: its programs end in .ts and .js, too.
    ...{ name: 'piece', width: 480, height: 400, entry: join(PAGES, 'piece.ts') },
    ...{ several: false, films: false, ends: false, source: true },
    file: /\.prop\.([jt]s|mjs)$/i,
    holds: () => false,
  },
  {
    ...{ name: 'formmotion', width: 1024, height: 768, entry: join(PAGES, 'formmotion.ts') },
    ...{ several: false, films: false, ends: true, source: true },
    file: /\.(draw\.(ya?ml|[jt]s|mjs)|clip\.([jt]s|mjs))$/i,
    holds: () => false,
  },
  {
    ...{ name: 'page', width: 1024, height: 768 },
    ...{ several: false, films: true, ends: true, source: false },
    file: /\.[cm]?[jt]sx?$/i,
    holds: () => false,
  },
]

export const kindNamed = (name: string): Kind | undefined => KINDS.find((kind) => kind.name === name)
