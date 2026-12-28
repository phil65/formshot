import type { Look } from './contract.js'

/** A picture as somebody asks for it: every field but `what` may be left out. */
export interface Request {
  /** A file, the text itself (`{body: {build: man}}`), or the data; several where the kind takes them (people). */
  what: unknown
  /** `house`, `person`, `page`, or the file of a page entry of one's own. Default: by the name and what is in it. */
  kind?: string
  /** The columns of the sheet: words the kind knows, or objects with its fields. */
  views?: (string | Look)[]
  /** The rows of the sheet: what is different in each. */
  rows?: Look[]
  /** For the building, as far as the kind has any. */
  options?: Record<string, unknown>
  /** Of one picture, in pixels. */
  width?: number
  height?: number
  background?: string
  /** What each picture shows, written under it. Default: when there is more than one. */
  labels?: boolean
  /** The rows side by side, the views below each other. */
  across?: boolean
  /** With `across`: so many side by side, the next ones below. */
  wrap?: number
  /** A folder whose formhouse, formfolk and three are taken: a project, or a checkout of one of them. */
  lib?: string
  /** The folder a page may read files from, when the input's own (the working folder for a text) is too narrow. */
  root?: string
  /** Without the graphics card: slower, and the same picture on every run. */
  software?: boolean
  /** Seconds one job may take. Default 60. */
  timeout?: number
}

/** A request that is understood: what goes to the daemon. */
export interface Job {
  kind: string
  /** The page entry. */
  entry: string
  /** formshot's own entry: its libraries are formshot's, not those beside the entry. */
  own: boolean
  /** For messages and the name of the picture. */
  name: string
  input: unknown
  /** What the names of files in the input are relative to, and the folder nothing is read outside of; real paths. */
  folder: string
  root: string
  options: Record<string, unknown>
  views: Look[]
  rows: Look[]
  width: number
  height: number
  background?: string
  labels?: boolean
  across: boolean
  wrap?: number
  lib?: string
  software: boolean
  timeout: number
}

export interface PictureFacts {
  label: string
  look: Look
  seconds: number
  says: string[]
  missing: string[]
}

export interface Facts {
  kind: string
  name: string
  width: number
  height: number
  /** What drew it, as WebGL names it. */
  renderer: string
  browser: string
  /** The version of each library that is in it, and where it is from when it isn't formshot's own. */
  libs: Record<string, string>
  /** The scene was there already from an earlier job. */
  kept: boolean
  /** Only what this job had to wait for. */
  seconds: { browser?: number; bundle?: number; build?: number; pictures: number; total: number }
  scene: string[]
  warnings: string[]
  pictures: PictureFacts[]
  /** What the page wrote; of formshot's own pages only the errors. */
  console: string[]
  /** What formshot did otherwise than asked or expected, and why. */
  notes: string[]
}

export interface Shot {
  png: Uint8Array
  facts: Facts
}
