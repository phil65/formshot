/**
 * A film as somebody names it. Its shots are the kind's matter; here is what stands around them in a file: which house it
 * shows, and how large its picture is.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { ClipWish, Request } from './types.js'
import { isRecord, isText, pathOf, readText } from './read.js'
import { isIn, placeOf } from './root-of.js'
import { SIDE } from './sheet.js'
import { ShotError } from './shot-error.js'

const FILE = /\.film\.(ya?ml|json)$/i
/** What a film without a size has. */
const SIZE = [1920, 1080]

export interface Film {
  /** For the page: the shots with what belongs to them, or the name of a film that is kept with the house. */
  data: unknown
  size: [width: number, height: number]
  /** The file it says it shows, and the folder of the film. */
  show?: string
  folder: string
}

/** Whether what is to be drawn is the file of a film, and nothing else. */
export function isFilm(what: unknown): boolean {
  const [only, ...others] = [what].flat()
  return !others.length && typeof only === 'string' && !isText(only) && FILE.test(only)
}

/** `formshot tour.film.yaml`: a film in the place of what it shows says itself what that is. */
export function filmFirst(request: Request): Request {
  if (request.film !== undefined || !isFilm(request.what)) return request
  return { ...request, what: undefined, film: [request.what].flat()[0] }
}

const asksForSecond = (looks: unknown) => [looks].flat().some((look) => isRecord(look) && look.at !== undefined)

/** A film has seconds of its own: nobody has to say them for a clip. With `at` it is a picture. */
export const clipWished = ({ clip, film, rows }: Request): ClipWish | undefined =>
  clip ?? (film !== undefined && !asksForSecond(rows) ? {} : undefined)

export function readFilm(given: unknown, cwd: string): Film {
  if (typeof given !== 'string') return filmIn(given, 'The film', cwd)
  if (isText(given)) return filmIn(readText(given, 'The film'), 'The film', cwd)
  // A name has no ending and no folder.
  if (!/\.\w+$|[\\/]/.test(given) && !existsSync(resolve(cwd, given)))
    return { data: given, size: sizeIn(SIZE, given), folder: cwd }
  const path = pathOf(given, cwd)
  return filmIn(readText(readFileSync(path, 'utf8'), path), path, dirname(path))
}

function filmIn(text: unknown, name: string, folder: string): Film {
  if (Array.isArray(text)) return { data: text, size: sizeIn(SIZE, name), folder }
  if (!isRecord(text))
    throw new ShotError(`${name} is no film: it needs shots, like shots: [{keys: [{focus: house}]}].`)
  const { version = 1, show, size = SIZE, ...data } = text
  if (version !== 1) throw new ShotError(`${name} has version ${JSON.stringify(version)}, and only 1 is known here.`)
  return { data, size: sizeIn(size, name), folder, ...(typeof show === 'string' && { show: show.trim() }) }
}

function sizeIn(size: unknown, name: string): [number, number] {
  const [least, most] = SIDE
  if (
    Array.isArray(size) &&
    size.length === 2 &&
    size.every((side) => typeof side === 'number' && side >= least && side <= most)
  )
    return [size[0], size[1]]
  throw new ShotError(
    `The size in ${name} is [width, height] in pixels (${least} to ${most}), like [1920, 1080], not ${JSON.stringify(size)}.`,
  )
}

const NAME_IT = 'or name the house beside the film: formshot villa.house.json --film tour.film.yaml'

/** The file a film shows. Read like any other a file names: not from outside its folder, or the root. */
export function shownBy({ show, folder }: Film, root: string | undefined): string {
  if (!show) throw new ShotError(`The film does not say what it shows: show: villa.house.json in it, ${NAME_IT}.`)
  const path = resolve(folder, show)
  const place = placeOf(folder, root)
  if (!existsSync(path))
    throw new ShotError(`The film shows "${show}", and there is no file ${path}: put it there, ${NAME_IT}.`)
  if (!isIn(place.root, realpathSync(path)))
    throw new ShotError(
      `The film shows "${show}", which is outside ${place.root}: name a folder that has both as root (--root FOLDER), ${NAME_IT}.`,
    )
  return path
}
