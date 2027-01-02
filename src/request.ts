/** From what somebody writes to a job: reads the files, finds the kind, and says what is wrong with it. */
import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { FPS, framesOf, NO_END } from './clip.js'
import type { Look } from './contract.js'
import { clipWished, type Film, filmFirst, readFilm, shownBy } from './film.js'
import { isMarkup, type Kind, kindNamed, KINDS } from './kinds.js'
import { readOver } from './over.js'
import { isRecord, isText, pathOf, readText } from './read.js'
import { placeOf } from './root-of.js'
import { SIDE } from './sheet.js'
import { ShotError } from './shot-error.js'
import type { Clip, Job, Request } from './types.js'

interface Given {
  /** Its file; none when the text itself was given. */
  path?: string
  data?: unknown
}

const isCode = (path: string) => kindNamed('page')!.file.test(path)

const kindOfFile = (path: string) => KINDS.find(({ file }) => file.test(path))

/** `kind`: the one that was named. */
function read(one: unknown, cwd: string, kind?: Kind): Given {
  if (typeof one !== 'string') return { data: one }
  if (isText(one)) return { data: kind?.source || isMarkup(one) ? { text: one } : readText(one, 'The text') }
  const path = pathOf(one, cwd)
  const { source = false } = kind ?? kindOfFile(path) ?? {}
  if (isCode(path) && !source) return { path }
  const text = readFileSync(path, 'utf8')
  return { path, data: source || isMarkup(text) ? { name: basename(path), text } : readText(text, path) }
}

/** The kind by the file's name, else by what is in it. */
function kindOf({ path, data }: Given): Kind {
  const kind = (path && kindOfFile(path)) || KINDS.find(({ holds }) => isRecord(data) && holds(data))
  if (kind) return kind
  const names = KINDS.map(({ name }) => name).join(', ')
  throw new ShotError(
    `${path ?? 'The text'} does not say what it is: name the kind (${names}), or the file like villa.house.json or anna.person.yaml.`,
  )
}

function wantedKind(word: string, cwd: string): Kind {
  const kind = kindNamed(word)
  if (kind) return kind
  if (isCode(word)) return { ...kindNamed('page')!, name: basename(word), entry: pathOf(word, cwd), several: true }
  throw new ShotError(
    `There is no kind "${word}". There are: ${KINDS.map(({ name }) => name).join(', ')}, or the file of a page entry of your own (my-kind.ts).`,
  )
}

/** `villa` of `/houses/villa.house.json`. */
const shortName = (path: string) => basename(path).replace(/(\.(house|scenery|person|prop|draw|clip))?\.[^.]+$/i, '')

function nameOf(given: Given[], kind: Kind): string {
  const names = given.map(({ path, data }) => {
    if (path) return shortName(path)
    const name = isRecord(data) && data.name
    return typeof name === 'string' && name ? name : kind.name
  })
  return names.length > 3 ? `${names[0]} and ${names.length - 1} more` : names.join(', ')
}

function lookList(value: unknown, field: string): Look[] | undefined {
  if (value === undefined) return undefined
  const list = Array.isArray(value) ? value : [value]
  if (!list.length) return undefined
  return list.map((one) => {
    if (typeof one === 'string' && one.trim()) return { view: one.trim() }
    if (isRecord(one)) return one
    throw new ShotError(
      `${field} is a list of words or objects, like ["front", {"view": "face"}], not ${JSON.stringify(one)}.`,
    )
  })
}

function numberIn(value: unknown, field: string, usual: number, [least, most]: [number, number]): number {
  if (value === undefined) return usual
  if (typeof value === 'number' && value >= least && value <= most) return value
  throw new ShotError(`${field} is a number from ${least} to ${most}, not ${JSON.stringify(value)}.`)
}

const FIELDS: Record<keyof Request, 'any' | 'string' | 'boolean' | 'record'> = {
  ...{
    what: 'any',
    kind: 'string',
    film: 'any',
    views: 'any',
    rows: 'any',
    clip: 'record',
    options: 'record',
    width: 'any',
    height: 'any',
  },
  ...{
    background: 'string',
    over: 'string',
    labels: 'boolean',
    across: 'boolean',
    wrap: 'any',
    lib: 'string',
    root: 'string',
    rootAs: 'string',
    software: 'boolean',
  },
  timeout: 'any',
}

function checkFields(request: Record<string, unknown>): void {
  for (const [field, value] of Object.entries(request)) {
    const sort = Object.hasOwn(FIELDS, field) ? FIELDS[field as keyof Request] : undefined
    if (!sort) throw new ShotError(`There is no field "${field}". There are: ${Object.keys(FIELDS).join(', ')}.`)
    if (value === undefined || sort === 'any') continue
    const right = sort === 'record' ? isRecord(value) : typeof value === sort
    if (!right)
      throw new ShotError(`${field} is ${sort === 'record' ? 'an object' : `a ${sort}`}, not ${JSON.stringify(value)}.`)
  }
}

const CLIP_FIELDS = ['from', 'to', 'fps', 'format']

function clipOf(request: Request, { name, ends }: Kind): Clip | undefined {
  const { film, views, rows } = request
  const clip = clipWished(request)
  if (clip === undefined) return undefined
  const strange = Object.keys(clip).find((key) => !CLIP_FIELDS.includes(key))
  if (strange) throw new ShotError(`A clip has no "${strange}". There are: ${CLIP_FIELDS.join(', ')}, like {to: 3}.`)
  if (clip.to === undefined && film === undefined && !ends) throw new ShotError(NO_END)
  if (clip.format !== undefined && !['mp4', 'webm'].includes(clip.format))
    throw new ShotError(`The format of a clip is mp4 or webm, not ${JSON.stringify(clip.format)}.`)
  if ([views, rows].flat().some((look) => isRecord(look) && look.at !== undefined))
    throw new ShotError(`A clip of a ${name} goes through its own seconds: leave out at, or the clip.`)
  const second: [number, number] = [0, 86_400]
  const wanted = {
    from: numberIn(clip.from, 'clip.from', 0, second),
    ...(clip.to !== undefined && { to: numberIn(clip.to, 'clip.to', 0, second) }),
    ...(clip.fps !== undefined && { fps: numberIn(clip.fps, 'clip.fps', FPS, [1, 120]) }),
    ...(clip.format && { format: clip.format }),
  }
  // What has an end may have it before that, and frames of its own.
  if (wanted.to !== undefined && film === undefined && !ends) framesOf({ fps: FPS, ...wanted, to: wanted.to })
  return wanted
}

/** A film is a view: the camera is where the film has it. */
function viewsOf({ views }: Request, film: Film | undefined, { name, films }: Kind): Look[] {
  if (!film) return lookList(views, 'views') ?? [{}]
  if (!films)
    throw new ShotError(
      `A ${name} has no films, only a house has: people move by orders (--order 'go: {to: [0, 0, 3]}' --clip 0..3).`,
    )
  if (views !== undefined)
    throw new ShotError(
      'A film has its own camera: leave out the views (--view), or the film. Its keys say from where one looks.',
    )
  return [{ film: film.data, label: 'film' }]
}

/** Of a film as it says, and smaller where several of its seconds are pictures on one sheet. */
function sizeOf(film: Film | undefined, clip: Clip | undefined, { width, height }: Kind): [number, number] {
  if (!film) return [width, height]
  const scale = clip ? 1 : Math.min(1, width / film.size[0])
  const clamp = (side: number) => Math.min(SIDE[1], Math.max(SIDE[0], Math.round(side * scale)))
  return [clamp(film.size[0]), clamp(film.size[1])]
}

function rootAsIn(name: string): string {
  if (/^\/[^/]+(\/[^/]+)*\/?$/.test(name)) return name.replace(/\/$/, '')
  throw new ShotError(`rootAs is what the files call their folder, like "/files", not ${JSON.stringify(name)}.`)
}

function libIn(lib: string, cwd: string): string {
  const folder = resolve(cwd, lib)
  if (statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return folder
  throw new ShotError(`There is no folder ${folder} to take the libraries from.`)
}

/** The film is read, and `what` is the file it shows when only the film was given. */
function shownIn({ film: given, ...request }: Request, cwd: string): Request & { film?: Film } {
  if (given === undefined) return request
  const film = readFilm(given, cwd)
  const none = [request.what].flat().every((one) => one === undefined || one === null || one === '')
  const root = request.root === undefined ? undefined : resolve(cwd, request.root)
  return { ...request, film, ...(none && { what: shownBy(film, root) }) }
}

/** `cwd`: what relative paths start from. */
export function readRequest(asked: Request, cwd = process.cwd()): Job {
  checkFields(asked as unknown as Record<string, unknown>)
  const { film, ...request } = shownIn(filmFirst(asked), cwd)
  const what = Array.isArray(request.what) ? request.what : [request.what]
  if (!what.length || what.some((one) => one === undefined || one === null || one === '')) {
    throw new ShotError('Say what to draw: a file, or the text itself in braces.')
  }
  const named = request.kind === undefined ? undefined : wantedKind(request.kind, cwd)
  const given = what.map((one) => read(one, cwd, named))
  const first = given[0]!
  const kind = named ?? kindOf(first)
  if (given.length > 1 && !kind.several) {
    throw new ShotError(`One ${kind.name} at a time: ${given.length} were given. Several people can be in one picture.`)
  }
  if (!kind.entry && !(first.path && isCode(first.path))) {
    throw new ShotError(`A page is a file with code (.ts, .js), not ${first.path ?? 'a text'}.`)
  }
  const views = viewsOf(request, film, kind)
  const clip = clipOf({ ...request, film }, kind)
  if (clip && request.over !== undefined) {
    throw new ShotError('A clip is not laid over a drawing: leave out over, or the clip. Single seconds are: --at 0.5.')
  }
  const [width, height] = sizeOf(film, clip, kind)
  const free = film ? [] : (['width', 'height'] as const).filter((side) => request[side] === undefined)
  return {
    kind: kind.name,
    entry: kind.entry ?? first.path!,
    own: kindNamed(kind.name) !== undefined && kind.entry !== undefined,
    name: nameOf(given, kind),
    input: kind.several && given.length > 1 ? given.map(({ data }) => data) : (first.data ?? null),
    ...placeOf(
      first.path ? dirname(first.path) : cwd,
      request.root === undefined ? undefined : resolve(cwd, request.root),
    ),
    ...(request.rootAs !== undefined && { rootAs: rootAsIn(request.rootAs) }),
    options: request.options ?? {},
    views,
    rows: lookList(request.rows, 'rows') ?? [{}],
    ...(clip && { clip }),
    width: Math.round(numberIn(request.width, 'width', width, SIDE)),
    height: Math.round(numberIn(request.height, 'height', height, SIDE)),
    ...(free.length && { free }),
    ...(request.background !== undefined && { background: request.background }),
    ...(request.over !== undefined && { over: readOver(request.over, cwd) }),
    ...(request.labels !== undefined && { labels: request.labels }),
    ...(request.across !== undefined && { across: request.across }),
    ...(request.wrap !== undefined && { wrap: Math.round(numberIn(request.wrap, 'wrap', 1, [1, 1000])) }),
    ...(request.lib !== undefined && { lib: libIn(request.lib, cwd) }),
    software: request.software ?? false,
    ...(request.timeout !== undefined && { timeout: numberIn(request.timeout, 'timeout', 60, [1, 3600]) }),
  }
}
