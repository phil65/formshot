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
  file: RegExp
  /** Whether data without such a name are one. */
  holds(data: Record<string, unknown>): boolean
}

const has = (data: Record<string, unknown>, ...fields: string[]) => fields.some((field) => Object.hasOwn(data, field))

export const KINDS: readonly Kind[] = [
  {
    ...{ name: 'house', width: 1024, height: 768, entry: join(PAGES, 'house.ts') },
    ...{ several: false, films: true },
    file: /\.(house\.(json|ya?ml)|haus)$/i,
    holds: (data) => has(data, 'floors', 'roofs', 'housewizard'),
  },
  {
    ...{ name: 'person', width: 400, height: 640, entry: join(PAGES, 'person.ts') },
    ...{ several: true, films: false },
    file: /\.person\.(json|ya?ml)$/i,
    holds: (data) => has(data, 'body', 'face', 'wear', 'hair', 'skin', 'style', 'manner', 'seed', 'look'),
  },
  {
    ...{ name: 'page', width: 1024, height: 768, several: false, films: true },
    file: /\.[cm]?[jt]sx?$/i,
    holds: () => false,
  },
]

export const kindNamed = (name: string): Kind | undefined => KINDS.find((kind) => kind.name === name)
