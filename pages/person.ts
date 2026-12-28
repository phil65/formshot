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
import type { Build, Frame, Look, Taken } from '../src/contract.js'
import { createStudio, type Studio } from './person-studio.js'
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
  /** Smooth, and flat when it was asked for. */
  objects: Partial<Record<Shading, FigureObject>>
}
type Shading = 'smooth' | 'flat'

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
  const strange = Object.keys(options).find((key) => key !== 'body')
  if (strange) throw new Error(`People are not built with "${strange}": the only option is body, fine or coarse.`)
  const warnings = checked(people)
  const body = oneOf(BODIES, options.body ?? 'fine', 'body')
  const model: Model = await readModel(new Uint8Array(await (await fetch(body)).arrayBuffer()))
  const cast = people.map((person): One => ({ figure: buildFigure(person as Person, model), objects: {} }))
  const studio = createStudio()
  const sheets = new WeakMap<Look[], Map<Look, Standing>>()
  return {
    warnings,
    moves: true,
    rows: people.map((person, who) => ({
      who,
      label: (person as Person).name ?? (people.length > 1 ? `person ${who + 1}` : ''),
    })),
    look(look, frame) {
      // All of a sheet are posed first: whole bodies are drawn at one scale, so it shows who is taller.
      if (!sheets.has(frame.all)) sheets.set(frame.all, posedAll(cast, frame))
      return take(studio, sheets.get(frame.all)!, look, frame)
    },
  }
}

// ── How they stand ──────────────────────────────────────────────────────────

/** Those that only differ in the camera are posed once. */
function posedAll(cast: One[], { all, clip }: Frame): Map<Look, Standing> {
  if (clip && clip.looks[0]!.orders === undefined)
    throw new Error(
      "Nobody moves in this clip: say what they do, --order 'go: {to: [0, 0, 3]}' (rows: [{orders: [{go: {to: [0, 0, 3]}}]}]).",
    )
  const known = new Map<string, Standing>()
  return new Map(
    all.map((look) => {
      const key = JSON.stringify({ ...look, view: undefined })
      if (!known.has(key)) known.set(key, standing(cast, look))
      return [look, known.get(key)!]
    }),
  )
}

function standing(cast: One[], look: Look): Standing {
  const strange = Object.keys(look).find((key) => !FIELDS.includes(key))
  if (strange) throw new Error(`A picture of a person has no "${strange}". There are: ${FIELDS.join(', ')}.`)
  const { who = 0, pose: name, mood, shapes, shading = 'smooth', orders, at } = look
  const one = cast[Number(who)]
  if (!one) throw new Error(`There is no person ${String(who)}: who counts from 0 to ${cast.length - 1}.`)
  const { figure } = one
  if (shading !== 'smooth' && shading !== 'flat')
    throw new Error(`shading is smooth or flat, not "${String(shading)}".`)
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
function materialOf({ material: { roughness, doubleSided = false } }: Part, shading: Shading): MeshStandardMaterial {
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

function take(studio: Studio, standings: Map<Look, Standing>, look: Look, frame: Frame): Taken {
  assertAlive(studio.renderer.getContext())
  const view = oneOf(VIEWS, look.view ?? 'front', 'view')
  const { one, pose, shading, says, moves } = standings.get(look)!
  const thing = (one.objects[shading] ??= figureObject(one.figure, { material: (part) => materialOf(part, shading) }))
  thing.applyPose(pose)
  const { clip } = frame
  const run = (clip?.looks ?? [look]).map((other) => boxIn(standings.get(other)!, view.frame))
  const centre = steady(run, clip ? clip.looks.indexOf(look) : 0, clip ? Math.round(clip.fps / 2) : 0)
  const all = view.frame === 'body' ? [...standings.values()].map((other) => boxIn(other, 'body')) : run
  const box = atOneScale(centre, all, view.frame === 'body')
  aim(view, box, frame)
  studio.light(box.getCenter(new Vector3()), (view.turn * Math.PI) / 180)
  const things = moves ? [thing.object, grid] : [thing.object]
  studio.scene.add(...things)
  try {
    return { picture: studio.draw(camera, frame), says }
  } finally {
    studio.scene.remove(...things)
  }
}

/**
 * The middle of what is seen, over half a second before and after in a clip: a camera that goes by the arms and the head of
 * each frame would sway with them, and hide what it should show.
 */
function steady(run: Box3[], at: number, reach: number): Vector3 {
  const near = Math.min(reach, at, run.length - 1 - at)
  const some = run.slice(at - near, at + near + 1)
  const sum = some.reduce((sum, box) => sum.add(box.getCenter(new Vector3())), new Vector3())
  return sum.divideScalar(some.length)
}

/** As large as the largest of `all`. Whole bodies are as wide as deep, and stand on the floor. */
function atOneScale(centre: Vector3, all: Box3[], whole: boolean): Box3 {
  const size = all.reduce((most, box) => most.max(box.getSize(new Vector3())), new Vector3())
  if (whole) {
    const tallest = Math.max(...all.map(({ max }) => max.y))
    centre.setY(tallest / 2)
    size.set(Math.max(size.x, size.z), tallest, Math.max(size.x, size.z))
  }
  return new Box3().setFromCenterAndSize(centre, size)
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
