/** People (formfolk): one or several, at one scale, in a pose, with a face, or in the middle of doing something. */
import {
  buildFigure,
  checkPerson,
  type Figure,
  type Model,
  MOODS,
  type Part,
  type Person,
  type Pose,
  posed,
  POSES,
  readModel,
  SHAPES,
  warningLines,
} from 'formfolk'
import { createActor, type Order, tell } from 'formfolk/act'
import coarse from 'formfolk/body-coarse.bin'
import fine from 'formfolk/body.bin'
import { type FigureObject, figureObject } from 'formfolk/three'
import { Box3, DoubleSide, FrontSide, GridHelper, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import type { Build, Frame, InClip, Look, Taken } from '../src/contract.js'
import { breathe } from './breathe.js'
import { createStudio, type Studio } from './studio.js'
import { assertAlive } from './webgl.js'

type FrameName = 'body' | 'face' | 'bust' | 'hand' | 'feet'

/** Degrees around the person (0 the front, 90 their left), degrees up, and what is in the picture. */
const VIEWS: Record<string, { turn: number; frame: FrameName; up?: number }> = {
  front: { turn: 0, frame: 'body' },
  side: { turn: 90, frame: 'body' },
  back: { turn: 180, frame: 'body' },
  'three-quarter': { turn: 35, frame: 'body' },
  above: { turn: 30, frame: 'body', up: 35 },
  face: { turn: 0, frame: 'face' },
  'face-side': { turn: 90, frame: 'face' },
  'face-three-quarter': { turn: 35, frame: 'face' },
  'face-back': { turn: 180, frame: 'face' },
  'face-above': { turn: 20, frame: 'face', up: 40 },
  bust: { turn: 15, frame: 'bust' },
  hand: { turn: 60, frame: 'hand' },
  feet: { turn: 30, frame: 'feet', up: 25 },
}
/** Which joints a frame goes by. */
const HANGS: Record<Exclude<FrameName, 'body'>, (joint: string) => boolean> = {
  face: (joint) => joint === 'head',
  bust: (joint) => ['head', 'neck', 'spine_3', 'left_shoulder', 'right_shoulder'].includes(joint),
  hand: (joint) => joint.startsWith('left_hand'),
  feet: (joint) => joint.includes('foot') || joint.includes('toe'),
}
const BODIES = { fine, coarse }
const FIELDS = ['who', 'view', 'pose', 'mood', 'shapes', 'shading', 'orders', 'at']

interface One {
  figure: Figure
  /** Smooth, and flat or as a toon when it was asked for. */
  objects: Partial<Record<Shading, FigureObject>>
}
const SHADINGS = ['smooth', 'flat', 'toon'] as const
type Shading = (typeof SHADINGS)[number]

/** What one picture shows, before a camera looks at it. */
interface Standing {
  one: One
  pose: Pose
  /** Of what a view shows, when it was asked for. */
  boxes: Partial<Record<FrameName, Box3>>
  shading: Shading
  says: string[]
  moves: boolean
}

/** Everybody on a sheet, or in a clip. */
interface Posed {
  standings: Map<Look, Standing>
  /** Of the largest who is seen whole: whole bodies are drawn at one scale. As wide as deep. */
  whole: Vector3
  /** In a clip a face or a hand is as large in every frame, by the largest of its own. */
  runs: Map<Look[], Vector3>
}

function oneOf<T>(table: Record<string, T>, name: unknown, what: string): T {
  if (Object.hasOwn(table, String(name))) return table[String(name)]!
  throw new Error(`There is no ${what} "${String(name)}". There are: ${Object.keys(table).join(', ')}.`)
}

function checked(people: unknown[]): string[] {
  const all = people.map((person) => ({ person, problems: checkPerson(person) }))
  const said = (severity: string) =>
    all.flatMap(({ person, problems }, i) => {
      const some = problems.filter((one) => one.severity === severity)
      const name = (person as Person | null)?.name ?? `person ${i + 1}`
      return warningLines(some, 20).map((line) => (people.length > 1 ? `${name}: ${line}` : line))
    })
  const errors = said('error')
  // It would be drawn as somebody else: a field that is not read is the usual one.
  if (errors.length) throw new Error(`Not drawn, there are errors:\n${errors.map((line) => `- ${line}`).join('\n')}`)
  return said('warning')
}

export const build: Build = async (input, { options }) => {
  const people = Array.isArray(input) ? (input as unknown[]) : [input ?? {}]
  if (!people.length) throw new Error('Say who to draw: at least one person, like {body: {build: woman}}.')
  const strange = Object.keys(options).find((key) => key !== 'body')
  if (strange) throw new Error(`People are not built with "${strange}": the only option is body, fine or coarse.`)
  const warnings = checked(people)
  const body = oneOf(BODIES, options.body ?? 'fine', 'body')
  const model: Model = await readModel(new Uint8Array(await (await fetch(body)).arrayBuffer()))
  const cast = people.map((person): One => ({ figure: buildFigure(person as Person, model), objects: {} }))
  const studio = createStudio()
  const sheets = new WeakMap<Look[], Promise<Posed>>()
  return {
    warnings,
    moves: true,
    rows: people.map((person, who) => ({
      who,
      label: (person as Person).name ?? (people.length > 1 ? `person ${who + 1}` : ''),
    })),
    async look(look, frame) {
      // All of a sheet are posed first: whole bodies are drawn at one scale, so it shows who is taller.
      if (!sheets.has(frame.all)) sheets.set(frame.all, posedAll(cast, frame))
      return take(studio, await sheets.get(frame.all)!, look, frame)
    },
  }
}

// ── How they stand ──────────────────────────────────────────────────────────

/** Those that only differ in the camera are posed once. */
async function posedAll(cast: One[], { all, clip }: Frame): Promise<Posed> {
  if (clip && all.every(({ orders }) => orders === undefined))
    throw new Error(
      "Nobody moves in this clip: say what they do, --order 'go: {to: [0, 0, 3]}' (rows: [{orders: [{go: {to: [0, 0, 3]}}]}]).",
    )
  const known = new Map<string, Standing>()
  const standings = new Map<Look, Standing>()
  const whole = new Vector3()
  for (const look of all) {
    // Beside those who move somebody may just stand, the same in every frame.
    const shown = clip && look.orders === undefined ? { ...look, at: undefined } : look
    const key = JSON.stringify({ ...shown, view: undefined })
    let one = known.get(key)
    if (!one) {
      one = standing(cast, shown)
      known.set(key, one)
      // A long clip is posed for seconds before its first picture.
      if (clip) await breathe()
      clip?.signal.throwIfAborted()
    }
    standings.set(look, one)
    const { frame } = viewOf(look)
    const box = boxIn(one, frame)
    if (frame === 'body') whole.max(new Vector3(wide(box), box.max.y, wide(box)))
  }
  return { standings, whole, runs: new Map() }
}

const viewOf = ({ view = 'front' }: Look) => oneOf(VIEWS, view, 'view')

const wide = ({ min, max }: Box3): number => Math.max(max.x - min.x, max.z - min.z)

function standing(cast: One[], look: Look): Standing {
  const strange = Object.keys(look).find((key) => !FIELDS.includes(key))
  if (strange) throw new Error(`A picture of a person has no "${strange}". There are: ${FIELDS.join(', ')}.`)
  const { who = 0, pose: name, mood, shapes, shading = 'smooth', orders, at } = look
  const one = cast[Number(who)]
  if (!one) throw new Error(`There is no person ${String(who)}: who counts from 0 to ${cast.length - 1}.`)
  const { figure } = one
  const isShading = (word: unknown): word is Shading => SHADINGS.includes(word as Shading)
  if (!isShading(shading)) throw new Error(`shading is ${SHADINGS.join(', ')}, not "${String(shading)}".`)
  if (orders !== undefined && name !== undefined)
    throw new Error('Whoever has orders is not in a pose: leave out pose or orders.')
  if (at !== undefined && orders === undefined)
    throw new Error('at is the second of what they do: it needs orders, like [{go: {to: [0, 0, 3]}}].')
  if (at !== undefined && typeof at !== 'number')
    throw new Error(`at is a number of seconds, not ${JSON.stringify(at)}.`)
  const acted = orders === undefined ? undefined : act(figure, orders, at ?? 0)
  const pose = acted?.pose ?? oneOf(POSES as Record<string, (figure: Figure) => Pose>, name ?? 'stand', 'pose')(figure)
  const face = { ...(mood !== undefined && oneOf<Record<string, number>>(MOODS, mood, 'mood')), ...shapesIn(shapes) }
  for (const [shape, amount] of Object.entries(face)) {
    const place = (SHAPES as readonly string[]).indexOf(shape)
    if (place < 0) throw new Error(`There is no face shape "${shape}". There are: ${SHAPES.join(', ')}.`)
    pose.shapes[place] = amount
  }
  return { one, pose, shading, says: acted?.says ?? [], moves: acted !== undefined, boxes: {} }
}

function shapesIn(shapes: unknown): Record<string, number> {
  if (shapes === undefined) return {}
  const right =
    typeof shapes === 'object' && shapes !== null && Object.values(shapes).every((one) => typeof one === 'number')
  if (!right)
    throw new Error(`shapes has a number for each face shape, like {jaw_drop: 0.6}, not ${JSON.stringify(shapes)}.`)
  return shapes as Record<string, number>
}

/** What they were told, from second 0 on, and where that has them by `at`. */
function act(figure: Figure, orders: unknown, at: number): { pose: Pose; says: string[] } {
  const actor = createActor(figure)
  const says = [orders].flat().map((order) => tell(actor, order as Order, 0).text)
  return { pose: actor.poseAt(at), says }
}

const boxIn = (one: Standing, frame: FrameName): Box3 => (one.boxes[frame] ??= boxOf(one.one.figure, one.pose, frame))

function boxOf(figure: Figure, pose: Pose, frame: FrameName): Box3 {
  const box = new Box3()
  const skin = figure.parts[0]!
  const at = posed(figure, skin, pose)
  const { joints, skinning } = figure.skeleton
  const wanted = frame === 'body' ? () => true : HANGS[frame]
  const point = new Vector3()
  for (let v = 0; v < at.length / 3; v++) {
    if (!wanted(joints[skinning[skin.joints[v * 4]!]!.follows]!.name)) continue
    box.expandByPoint(point.set(at[v * 3]!, at[v * 3 + 1]!, at[v * 3 + 2]!))
  }
  return box
}

// ── The picture ─────────────────────────────────────────────────────────────

const materials = new Map<string, MeshStandardMaterial>()

/** One for each kind of surface, kept for all people: a new one would be compiled again. */
function materialOf(
  { material: { roughness, doubleSided = false } }: Part,
  shading: Exclude<Shading, 'toon'>,
): MeshStandardMaterial {
  const key = `${roughness}:${doubleSided}:${shading}`
  let material = materials.get(key)
  if (!material) {
    const side = doubleSided ? DoubleSide : FrontSide
    material = new MeshStandardMaterial({ vertexColors: true, roughness, flatShading: shading === 'flat', side })
    materials.set(key, material)
  }
  return material
}

const camera = new PerspectiveCamera(24, 1, 0.05, 60)
/** Lines half a metre apart under people who move: a foot that slides shows against them. */
const grid = new GridHelper(40, 80, 0x9a968f, 0xc9c5bd)
grid.position.y = 0.002

function take(studio: Studio, posed: Posed, look: Look, frame: Frame): Taken {
  assertAlive(studio.renderer.getContext())
  const view = viewOf(look)
  const { one, pose, shading, says, moves } = posed.standings.get(look)!
  // A toon has formfolk's own paint and ink line.
  const thing = (one.objects[shading] ??= figureObject(
    one.figure,
    shading === 'toon' ? { shading } : { material: (part) => materialOf(part, shading) },
  ))
  thing.applyPose(pose)
  const box = boxFor(posed, look, view.frame, frame)
  aim(view, box, frame)
  const middle = box.getCenter(new Vector3())
  studio.light(middle, (view.turn * Math.PI) / 180)
  // The lines go along with whoever goes far, a whole line at a time: they stay where they are on the floor.
  grid.position.set(Math.round(middle.x * 2) / 2, grid.position.y, Math.round(middle.z * 2) / 2)
  const things = moves ? [thing.object, grid] : [thing.object]
  studio.scene.add(...things)
  try {
    return { picture: studio.draw(camera, frame), says }
  } finally {
    studio.scene.remove(...things)
  }
}

/** What the camera shows: in the middle what this look has there, and as large as the largest it is compared with. */
function boxFor({ standings, whole, runs }: Posed, look: Look, name: FrameName, { clip }: Frame): Box3 {
  const boxOfLook = (other: Look) => boxIn(standings.get(other)!, name)
  const centre = clip ? steady(clip, boxOfLook) : boxOfLook(look).getCenter(new Vector3())
  if (name === 'body') return new Box3().setFromCenterAndSize(centre.setY(whole.y / 2), whole)
  const run = clip?.looks ?? [look]
  let size = runs.get(run)
  if (!size) {
    size = new Vector3()
    const one = new Vector3()
    for (const other of run) size.max(boxOfLook(other).getSize(one))
    runs.set(run, size)
  }
  return new Box3().setFromCenterAndSize(centre, size)
}

/**
 * The middle of what is seen, over half a second before and after: a camera that goes by the arms and the head of each frame
 * would sway with them, and hide what it should show.
 */
function steady({ looks, at, fps }: InClip, boxOfLook: (look: Look) => Box3): Vector3 {
  const near = Math.min(Math.round(fps / 2), at, looks.length - 1 - at)
  const sum = new Vector3()
  const one = new Vector3()
  for (const look of looks.slice(at - near, at + near + 1)) sum.add(boxOfLook(look).getCenter(one))
  return sum.divideScalar(near * 2 + 1)
}

function aim({ turn, up, frame: name }: (typeof VIEWS)[string], box: Box3, { width, height }: Frame): void {
  const [centre, size] = [box.getCenter(new Vector3()), box.getSize(new Vector3())]
  const whole = name === 'body'
  const tall = Math.max(size.y, (Math.max(size.x, size.z) * height) / width) * (whole ? 1.12 : 1.3)
  const distance = tall / 2 / Math.tan((camera.fov * Math.PI) / 360)
  const [around, above] = [turn, up ?? (whole ? 4 : 0)].map((degrees) => (degrees * Math.PI) / 180) as [number, number]
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  camera.position.set(
    centre.x + distance * Math.sin(around) * Math.cos(above),
    centre.y + distance * Math.sin(above),
    centre.z + distance * Math.cos(around) * Math.cos(above),
  )
  camera.lookAt(centre)
}
