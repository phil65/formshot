/** From what somebody writes to a job: reads the files, finds the kind, and says what is wrong with it. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { parse } from 'yaml'
import { FPS, framesOf } from './clip.js'
import type { Look } from './contract.js'
import { type Kind, kindNamed, KINDS } from './kinds.js'
import { placeOf } from './root-of.js'
import { messageOf, ShotError } from './shot-error.js'
import type { Clip, Job, Request } from './types.js'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

interface Given {
  /** Its file; none when the text itself was given. */
  path?: string
  data?: unknown
}

/** Whether a word is the thing itself and not the name of its file. */
export const isText = (word: string): boolean => /^\s*[{[]/.test(word) || word.includes('\n')

export function readText(text: string, name: string): unknown {
  try {
    return parse(text)
  } catch (error) {
    throw new ShotError(`${name} can't be read as YAML or JSON: ${messageOf(error)}`)
  }
}

function pathOf(word: string, cwd: string): string {
  const path = resolve(cwd, word)
  if (!existsSync(path)) {
    throw new ShotError(
      `There is no file ${path}. Give a path, or the text itself in braces: '{body: {build: woman}}'.`,
    )
  }
  if (!statSync(path).isFile()) throw new ShotError(`${path} is a folder: name the file in it.`)
  return path
}

const isCode = (path: string) => kindNamed('page')!.file.test(path)

function read(one: unknown, cwd: string): Given {
  if (typeof one !== 'string') return { data: one }
  if (isText(one)) return { data: readText(one, 'The text') }
  const path = pathOf(one, cwd)
  return isCode(path) ? { path } : { path, data: readText(readFileSync(path, 'utf8'), path) }
}

/** The kind by the file's name, else by what is in it. */
function kindOf({ path, data }: Given): Kind {
  const kind =
    KINDS.find(({ file }) => path && file.test(path)) ?? KINDS.find(({ holds }) => isRecord(data) && holds(data))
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
const shortName = (path: string) => basename(path).replace(/(\.(house|person))?\.[^.]+$/i, '')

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
    views: 'any',
    rows: 'any',
    clip: 'record',
    options: 'record',
    width: 'any',
    height: 'any',
  },
  ...{
    background: 'string',
    labels: 'boolean',
    across: 'boolean',
    wrap: 'any',
    lib: 'string',
    root: 'string',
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

function clipOf({ clip, views, rows }: Request, { name, still }: Kind): Clip | undefined {
  if (clip === undefined) return undefined
  if (still) throw new ShotError(still)
  const strange = Object.keys(clip).find((key) => !CLIP_FIELDS.includes(key))
  if (strange) throw new ShotError(`A clip has no "${strange}". There are: ${CLIP_FIELDS.join(', ')}, like {to: 3}.`)
  if (clip.to === undefined) throw new ShotError('A clip needs the second it goes to: --clip 0..3 (clip: {to: 3}).')
  if (clip.format !== undefined && !['mp4', 'webm'].includes(clip.format))
    throw new ShotError(`The format of a clip is mp4 or webm, not ${JSON.stringify(clip.format)}.`)
  if ([views, rows].flat().some((look) => isRecord(look) && look.at !== undefined))
    throw new ShotError(`A clip of a ${name} goes through its own seconds: leave out at, or the clip.`)
  const second: [number, number] = [0, 86_400]
  const wanted = {
    from: numberIn(clip.from, 'clip.from', 0, second),
    to: numberIn(clip.to, 'clip.to', 0, second),
    fps: numberIn(clip.fps, 'clip.fps', FPS, [1, 120]),
    ...(clip.format && { format: clip.format }),
  }
  framesOf(wanted)
  return wanted
}

function libIn(lib: string, cwd: string): string {
  const folder = resolve(cwd, lib)
  if (statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return folder
  throw new ShotError(`There is no folder ${folder} to take the libraries from.`)
}

/** `cwd`: what relative paths start from. */
export function readRequest(request: Request, cwd = process.cwd()): Job {
  checkFields(request as unknown as Record<string, unknown>)
  const what = Array.isArray(request.what) ? request.what : [request.what]
  if (!what.length || what.some((one) => one === undefined || one === null || one === '')) {
    throw new ShotError('Say what to draw: a file, or the text itself in braces.')
  }
  const given = what.map((one) => read(one, cwd))
  const first = given[0]!
  const kind = request.kind === undefined ? kindOf(first) : wantedKind(request.kind, cwd)
  if (given.length > 1 && !kind.several) {
    throw new ShotError(`One ${kind.name} at a time: ${given.length} were given. Several people can be in one picture.`)
  }
  if (!kind.entry && !(first.path && isCode(first.path))) {
    throw new ShotError(`A page is a file with code (.ts, .js), not ${first.path ?? 'a text'}.`)
  }
  const clip = clipOf(request, kind)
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
    options: request.options ?? {},
    views: lookList(request.views, 'views') ?? [{}],
    rows: lookList(request.rows, 'rows') ?? [{}],
    ...(clip && { clip }),
    width: Math.round(numberIn(request.width, 'width', kind.width, [16, 8192])),
    height: Math.round(numberIn(request.height, 'height', kind.height, [16, 8192])),
    ...(request.background !== undefined && { background: request.background }),
    ...(request.labels !== undefined && { labels: request.labels }),
    ...(request.across !== undefined && { across: request.across }),
    ...(request.wrap !== undefined && { wrap: Math.round(numberIn(request.wrap, 'wrap', 1, [1, 1000])) }),
    ...(request.lib !== undefined && { lib: libIn(request.lib, cwd) }),
    software: request.software ?? false,
    // A frame in software takes up to about a second.
    timeout: numberIn(request.timeout, 'timeout', Math.min(3600, 60 + (clip ? framesOf(clip) : 0)), [1, 3600]),
  }
}
