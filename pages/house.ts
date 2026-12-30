/** A house (formhouse): its cameras are sides, corners, floors, rooms and things by their id. */
import {
  checkHouse,
  closest,
  entries,
  type FileContent,
  fillProps,
  find,
  type House,
  readFiles,
  unpackHouse,
  warningLines,
} from 'formhouse'
import type { ViewTarget } from 'formhouse/agent'
import { FOV, resolve, sees, Stage } from 'formhouse/view'
import { PerspectiveCamera, Raycaster } from 'three'
import type { Build, Frame, Look, Taken } from '../src/contract.js'
import { Films } from './house-film.js'
import { assertAlive } from './webgl.js'

type Target = ViewTarget & { view: string }

const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'above']
const FIELDS = ['view', 'from', 'focus', 'around', 'eyes', 'lines', 'underlay', 'alone']
const HOW =
  'A view is "outside", a side or corner ("south-east"), "above", the id of a floor, room or thing ("kitchen"), one of these from a side ("kitchen@above"), or an object {view, from, focus, around, eyes, lines, alone}.'

/** From a side, the camera of a large picture would be anywhere: a list longer than this helps nobody. */
const MOST_IDS = 40

function listed(ids: string[]): string {
  return ids.length > MOST_IDS
    ? `${ids.slice(0, MOST_IDS).join(', ')} and ${ids.length - MOST_IDS} more`
    : ids.join(', ')
}

/** Written as itself, or packed as one file (`.haus`): a house with all its pictures and pieces in it. */
function houseIn(input: unknown): unknown {
  const packed = typeof input === 'object' && input !== null && 'house' in input && !('floors' in input)
  return packed ? unpackHouse(JSON.stringify(input)).house : input
}

function refuse(problems: { message: string; severity: string }[]): void {
  const errors = problems.filter(({ severity }) => severity === 'error')
  if (!errors.length) return
  const lines = errors.slice(0, 20).map(({ message }) => `- ${message}`)
  if (errors.length > 20) lines.push(`- and ${errors.length - 20} more`)
  throw new Error(`The house has errors and is not drawn:\n${lines.join('\n')}`)
}

export const build: Build = async (input, host) => {
  const given = houseIn(input)
  refuse(checkHouse(given, { placement: false }))
  const written = given as Parameters<typeof fillProps>[0]
  const files = await readFiles(written, (name): Promise<FileContent> => host.file(name))
  // The others that are missing show as a framed cross; these the caller can have with one word.
  const outside = Object.values(files).filter((one) => one instanceof Error && one.name === 'Refused') as Error[]
  if (outside.length) throw new Error(`The house is not drawn: ${outside.map(({ message }) => message).join('; ')}`)
  const { house, of } = await fillProps(written, files)
  const problems = checkHouse(written, { files, props: of })
  refuse(problems)
  const stage = new Stage(house, { files })
  const films = new Films(stage)
  return {
    moves: true,
    lasts: (look) => films.lasts(look),
    look(look, frame) {
      assertAlive(stage.renderer.getContext())
      return look.film === undefined ? take(stage, look, frame) : films.look(look, frame)
    },
    says: whatIsThere(house),
    warnings: warningLines(problems as Parameters<typeof warningLines>[0]),
  }
}

/** The ids a view can name. */
function whatIsThere(house: House): string[] {
  const floors = house.floors.map(
    ({ id, rooms }) => `${id}${rooms.length ? ` (${rooms.map((one) => one.id).join(', ')})` : ''}`,
  )
  const things = house.objects.map(({ id }) => id)
  const films = (house.films ?? []).map(({ id }) => id)
  return [
    `floors (rooms): ${listed(floors) || 'none'}`,
    ...(things.length ? [`things: ${listed(things)}`] : []),
    ...(films.length ? [`films: ${listed(films)}`] : []),
  ]
}

// ── From where ──────────────────────────────────────────────────────────────

function idIn(house: House, word: unknown): string {
  const found = find(house, String(word))
  if (found) return found.id
  const ids = entries(house).map(({ id }) => id)
  const near = closest(String(word), ids)
  throw new Error(
    `There is no "${String(word)}" in this house${near.length ? `; did you mean ${near.join(' or ')}?` : `. There are: ${listed(ids)}.`} ${HOW}`,
  )
}

function sideIn(word: unknown): Pick<ViewTarget, 'from'> {
  const side = String(word).trim().toLowerCase()
  if (!SIDES.includes(side)) throw new Error(`"from" is one of ${SIDES.join(', ')}, not "${String(word)}".`)
  return { from: side as NonNullable<ViewTarget['from']> }
}

/** `south-east`, `ground`, `kitchen@above`. */
function shortView(house: House, word: string): ViewTarget {
  const [what = '', from] = word.split('@').map((one) => one.trim())
  const side = from === undefined ? {} : sideIn(from)
  const lower = what.toLowerCase()
  if (!what || lower === 'outside') return { view: 'outside', ...side }
  if (SIDES.includes(lower)) return { view: 'outside', ...sideIn(lower), ...side }
  const id = idIn(house, what)
  if (id === 'house' || id === 'scene') return { view: 'outside', ...side }
  return house.floors.some((floor) => floor.id === id) ? { view: id, ...side } : { focus: id, ...side }
}

function targetOf(house: House, look: Look): Target {
  const strange = Object.keys(look).find((key) => !FIELDS.includes(key))
  if (strange) throw new Error(`A view of a house has no "${strange}". ${HOW}`)
  const { view, from, focus, around, eyes, lines, underlay, alone } = look
  const target: ViewTarget = {
    ...(view !== undefined && shortView(house, String(view))),
    ...(from !== undefined && sideIn(from)),
    ...(focus !== undefined && { focus: idIn(house, focus) }),
    ...(around !== undefined && { around: [around].flat().map((id) => idIn(house, id)) }),
    ...(eyes !== undefined && { eyes: idIn(house, eyes) }),
    ...(typeof lines === 'boolean' && { lines }),
    ...(typeof underlay === 'boolean' && { underlay }),
    ...(typeof alone === 'boolean' && { alone }),
  }
  if (target.alone && !house.objects.some(({ id }) => id === target.focus)) {
    throw new Error('Only a thing can be alone in the picture: {focus: <id of a thing>, alone: true}.')
  }
  if (target.alone && target.from === 'above')
    throw new Error('A thing alone is seen from a side or corner, not from above: leave out alone, or say from: south.')
  return resolve(house, target)
}

// ── The picture ─────────────────────────────────────────────────────────────

async function take(stage: Stage, look: Look, frame: Frame): Promise<Taken> {
  const target = targetOf(stage.house, look)
  if (target.alone) return alone(stage, target, frame)
  // The walls of a floor are built when it is first shown, and their pictures come a little later.
  for (let again = 0; ; again++) {
    let arrived = false
    stage.onChange = () => (arrived = true)
    const url = shoot(stage, { target, ...frame })
    await stage.materials.loaded()
    if (!arrived || again === 2) return { picture: await imageOf(url), ...remarks(stage, target, frame) }
  }
}

const shoot = (stage: Stage, { target, width, height, portrait }: Frame & { target: Target; portrait?: number }) =>
  // The stage gives JPEG only: at its best nobody sees that.
  stage.shoot({ target, width, height, quality: 1, ...(portrait !== undefined && { portrait }) })

async function imageOf(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

/** Where a side is, as an angle from the south towards the east. */
const turnOf = (side: string) => ((4 - SIDES.indexOf(side)) * Math.PI) / 4

/** Without the house: from the side that was asked for, else from its front and from behind. */
async function alone(stage: Stage, { focus, from }: Target, frame: Frame): Promise<Taken> {
  await stage.materials.loaded()
  // formhouse counts from the front of the thing, and a side is one of the house.
  const front = ((stage.house.objects.find(({ id }) => id === focus)?.rotation ?? 0) * Math.PI) / 180
  const turns = from ? [front - turnOf(from)] : [0.5, Math.PI + 0.5]
  const canvas = document.createElement('canvas')
  canvas.width = frame.width
  canvas.height = frame.height
  const width = Math.floor(frame.width / turns.length)
  for (const [i, portrait] of turns.entries()) {
    const url = shoot(stage, { ...frame, width, target: { view: 'outside', focus: focus! }, portrait })
    canvas.getContext('2d')!.drawImage(await imageOf(url), i * width, 0)
  }
  return { picture: canvas, says: [`alone, from the ${from ?? 'front and from behind'}`] }
}

// ── What there is to say about it ───────────────────────────────────────────

function remarks(stage: Stage, target: Target, { width, height }: Frame): Pick<Taken, 'says' | 'missing'> {
  const { house } = stage
  stage.seeThrough = target.lines === true
  try {
    stage.show({ view: target.view })
    const camera = new PerspectiveCamera(target.eyes ? 65 : FOV, width / height, 0.1, 400)
    const pose = stage.pose(target, camera.aspect)
    camera.position.copy(pose.position)
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()
    const { x, z } = camera.position
    const floor = house.floors.find(({ id }) => id === target.view)?.id
    const eyes = { camera, target: pose.target, view: target.view, close: target.focus !== undefined }
    const words = sees(stage, { ...eyes, ...(target.eyes && { standing: { floor, position: [x, -z] } }) })
    const says = [`${target.view === 'outside' ? 'outside' : `floor ${target.view}`}, ${plainly(words)}`]
    const wanted = [target.focus, ...(target.around ?? [])].flatMap((id) => (id === undefined ? [] : [id]))
    return { says, missing: wanted.flatMap((id) => whyMissing(stage, target, camera, id) ?? []) }
  } finally {
    stage.seeThrough = false
    stage.show({ view: 'outside' })
  }
}

/** formhouse says it of a person in front of the screen. */
const plainly = (words: string) =>
  words
    .replace('they stand ', 'standing ')
    .replace(' and look ', ', looking ')
    .replace('. In the middle of their picture, left to right: nothing special', '')
    .replace('. In the middle of their picture, left to right:', '; in the middle, left to right:')

function whyMissing(stage: Stage, target: Target, camera: PerspectiveCamera, id: string): string | undefined {
  const { house } = stage
  const box = stage.box(id)
  if (!box || box.isEmpty()) {
    if (house.lines?.some((line) => line.id === id) && !target.lines) {
      return `"${id}" is a cable or pipe in the wall: add lines: true to see it.`
    }
    const { view } = resolve(house, { focus: id })
    return `"${id}" is not in this picture${view === target.view ? '' : `: it is seen in the view "${view}"`}.`
  }
  const object = house.objects.find((one) => one.id === id)
  if (!object) return undefined
  const middle = box.getCenter(camera.position.clone())
  const way = middle.clone().sub(camera.position)
  const radius = box.getSize(way.clone()).length() / 2
  const ray = new Raycaster(camera.position, way.clone().normalize(), 0, Math.max(0.1, way.length() - radius))
  if (!stage.hidden(ray)) return undefined
  const inside = object.floor && object.floor !== target.view ? `, or in the view "${object.floor}"` : ''
  return `"${id}" is behind a wall or roof here: look from another side (from: ${SIDES.slice(0, 4).join(', ')}, …)${inside}.`
}
