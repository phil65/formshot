import type { Look } from './contract.js'
import type { Over } from './over.js'

/** `mp4` is H.264, `webm` VP9. */
export type VideoFormat = 'mp4' | 'webm'

/** A clip as somebody asks for it. */
export interface ClipWish {
  /** Seconds. Default 0. */
  from?: number
  /** Default: the end of what has one (a film, an SVG that moves); everything else needs it. */
  to?: number
  /** Frames a second. Default: those it was made for, else 24. */
  fps?: number
  /** Default: MP4 where the browser can write it, else WebM. */
  format?: VideoFormat
}
export interface Clip extends ClipWish {
  from: number
}

/** A picture as somebody asks for it: every field but `what` (or `film`) may be left out. */
export interface Request {
  /** A file, the text itself (`{body: {build: man}}`), or the data; several where the kind takes them (people). */
  what?: unknown
  /** `house`, `piece`, `scenery`, `person`, `svg`, `page`, or the file of a page entry of one's own. Default: by the name and what is in it. */
  kind?: string
  /**
   * Of a house: a film file, its text or its data, or the name of one that is kept with the house. All of it is a clip, or
   * what `clip` says; with `at` in the rows a picture of those seconds. A file that says what it shows can be `what` itself.
   */
  film?: unknown
  /** The columns of the sheet: words the kind knows, or objects with its fields. */
  views?: (string | Look)[]
  /** The rows of the sheet: what is different in each. */
  rows?: Look[]
  /** A video of these seconds instead of a picture; the whole sheet moves. The picture is then a sheet of stills. */
  clip?: ClipWish
  /** For the building, as far as the kind has any: a piece's own, `{ width: 1.2 }`. */
  options?: Record<string, unknown>
  /** Of one picture, in pixels. Default: its own size if it has one; with one side given the other follows. */
  width?: number
  height?: number
  background?: string
  /**
   * A drawing (PNG, JPEG, WebP, GIF) that each picture is laid over, or a part of it: `sheet.png@left,top,right,bottom`. The
   * figures are brought to one scale; what only the drawing has is cyan, what only the picture has red.
   */
  over?: string
  /** What each picture shows, written under it. Default: when there is more than one. */
  labels?: boolean
  /** The rows side by side, the views below each other. Default: in a clip with several rows. */
  across?: boolean
  /** So many side by side, the next ones below: the rows with `across`, the views when there is only one row. */
  wrap?: number
  /** A folder whose formhouse, formfolk and three are taken: a project, or a checkout of one of them. */
  lib?: string
  /** The folder a page may read files from, when the input's own (the working folder for a text) is too narrow. */
  root?: string
  /** What the files themselves call that folder, `/files`: a name in them that begins so is looked up there. */
  rootAs?: string
  /** Without the graphics card: slower, and the same picture on every run. */
  software?: boolean
  /** Seconds one job may take. Default 60, for a clip and one more for each frame, or ten for a film in software. */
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
  rootAs?: string
  options: Record<string, unknown>
  views: Look[]
  rows: Look[]
  clip?: Clip
  width: number
  height: number
  /** The sides nobody asked for: what has a size of its own gets that. */
  free?: ('width' | 'height')[]
  background?: string
  over?: Over
  labels?: boolean
  across?: boolean
  wrap?: number
  lib?: string
  software: boolean
  /** Only when somebody asked for one. */
  timeout?: number
}

export interface PictureFacts {
  label: string
  look: Look
  seconds: number
  says: string[]
  missing: string[]
}

export interface ClipFacts {
  format: VideoFormat
  /** As browsers name it: `avc1.64001f`. */
  codec: string
  /** Seconds. */
  from: number
  to: number
  fps: number
  frames: number
  width: number
  height: number
  bytes: number
  /** Encoding begins with reading the picture back from the card, so on one it has a part of the drawing, too. */
  seconds: { drawing: number; encoding: number }
  /** The seconds that the stills show. */
  stills: number[]
  /** From which second to which hardly anything can be seen, beside the fades a film asks for. */
  dark?: [from: number, to: number][]
}

export interface Facts {
  kind: string
  name: string
  /** Of the PNG. */
  width: number
  height: number
  clip?: ClipFacts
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
  /** Of a clip: each picture that moves in it, as its first frame says it. */
  pictures: PictureFacts[]
  /** What the page wrote; of formshot's own pages only the errors. */
  console: string[]
  /** What formshot did otherwise than asked or expected, and why. */
  notes: string[]
}

export interface Shot {
  /** The picture; of a clip its stills. */
  png: Uint8Array
  video?: Uint8Array
  facts: Facts
}
