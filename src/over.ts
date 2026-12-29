/** A drawing that the pictures are laid over: read here, compared in the page (`pages/over.ts`). */
import { readFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { ShotError } from './shot-error.js'

export interface Over {
  /** For what is said about it. */
  name: string
  /** As browsers name it: `image/png`. */
  type: string
  /** Base64. */
  data: string
  /** A part of it, in its pixels: left, top, right, bottom. */
  cut?: [number, number, number, number]
}

/** Megabytes: a job goes over the socket as one text. */
const MOST = 20

const starts = (bytes: Uint8Array, text: string, at = 0) =>
  [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0))

const TYPES: [type: string, is: (bytes: Uint8Array) => boolean][] = [
  ['image/png', (bytes) => starts(bytes, '\x89PNG')],
  ['image/jpeg', (bytes) => starts(bytes, '\xff\xd8\xff')],
  ['image/gif', (bytes) => starts(bytes, 'GIF8')],
  ['image/webp', (bytes) => starts(bytes, 'RIFF') && starts(bytes, 'WEBP', 8)],
]

/** `sheet.png`, or a part of it: `sheet.png@0,0,400,900`. */
export function readOver(word: string, cwd: string): Over {
  const part = /^(.+)@(\d+),(\d+),(\d+),(\d+)$/.exec(word)
  // A file may have such a name itself.
  const fileAt = (name: string) => {
    const stat = statSync(resolve(cwd, name), { throwIfNoEntry: false })
    return stat?.isFile() ? stat : undefined
  }
  const whole = !part || fileAt(word) !== undefined
  const path = resolve(cwd, whole ? word : part[1]!)
  const file = fileAt(path)
  if (!file) {
    throw new ShotError(
      `There is no file ${path} to lay the picture over: over is the path of a drawing (PNG, JPEG, WebP, GIF), or a part of it, sheet.png@left,top,right,bottom.`,
    )
  }
  if (file.size > MOST * 1024 * 1024) {
    throw new ShotError(
      `${path} has ${(file.size / 1024 / 1024).toFixed(1)} MB: a drawing to lay a picture over has at most ${MOST}.`,
    )
  }
  const bytes = readFileSync(path)
  const type = TYPES.find(([, is]) => is(bytes))?.[0]
  if (!type) throw new ShotError(`${path} is no PNG, JPEG, WebP or GIF: a picture can only be laid over one of these.`)
  const over = { name: basename(path), type, data: bytes.toString('base64') }
  if (whole) return over
  const cut = part.slice(2).map(Number) as [number, number, number, number]
  if (cut[2] <= cut[0] || cut[3] <= cut[1]) {
    throw new ShotError(
      `The part @${cut.join(',')} of ${over.name} is empty: write left,top,right,bottom in its pixels, like @0,0,400,900.`,
    )
  }
  return { ...over, cut }
}
