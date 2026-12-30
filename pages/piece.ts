/**
 * A piece of furniture by itself, from the file of its program (`chair.prop.ts`). formhouse runs the program here in its
 * sandbox, as it does for a house that names one.
 */
import * as formhouse from 'formhouse'
import { buildObject, type DoorLeaf, finishPainting, leavesIn, MaterialLibrary } from 'formhouse/three'
import {
  Box3,
  type Camera,
  Color,
  type Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Vector3,
} from 'three'
import type { Build, Frame, Host, Look, Taken } from '../src/contract.js'
import { createStudio } from './studio.js'
import { assertAlive } from './webgl.js'

interface View {
  turn: number
  up?: number
}
/** Degrees around the piece (0 its front, 90 its right as one stands before it). `up`: seen a little from above, not straight on. */
const VIEWS: Record<string, View> = {
  front: { turn: 0 },
  back: { turn: 180 },
  left: { turn: -90 },
  right: { turn: 90 },
  above: { turn: 0, up: 90 },
  'three-quarter': { turn: 35, up: 22 },
}
const SHEET = ['front', 'right', 'three-quarter']
const FIELDS = ['view', 'options', 'seed', 'look', 'grey', 'high', 'open']
const PAPER = '#eef0f1'
const GREY = '#b9b9b9'
/** The same in every part: what is left to see is the form. */
const PLAIN = { surface: GREY, accent: GREY, glow: undefined }
/** The lamps of the studio are set for a person: the largest piece of a sheet is made as large, this far around its middle. */
const REACH = 1.5
/** Of a picture, the part that the largest piece fills. */
const FILLED = 0.86
const LENS = 20
/** So many stay built for the next look, or all of a larger sheet. */
const KEPT = 24

type Options = Record<string, number | string | boolean>
type Check = Awaited<ReturnType<typeof formhouse.checkProp>>

/** One way to make the piece: what a row says, beside from where it is seen. */
interface Way {
  options: Options
  seed?: number | string
  look?: string | formhouse.Look
  high?: number
  grey: boolean
  open?: Open
}
/** All that opens on it, or how far; or only these; or each so far (0 shut, 1 wide open). */
type Open = boolean | number | string[] | Record<string, number>
interface Made {
  check: Check
  /** What opens on it. */
  leaves: string[]
  group: Group
  box: Box3
}

export const build: Build = async (input, host) => {
  const { text } = input as { text?: unknown }
  if (typeof text !== 'string') throw new Error('A piece is the file of its program, chair.prop.ts, or its text.')
  // Asked of the whole module: an import of what an older one doesn't have would only be a mistake of the bundle.
  if (!formhouse.checkProp || !formhouse.propOptions)
    throw new Error(
      'A piece by itself needs formhouse 0.11 or newer: update the one in the folder that `lib` (--lib) names, or leave that out.',
    )
  const workshop = new Workshop(text, host)
  const { check, leaves } = await workshop.make(wayOf({}, host))
  workshop.usual = check
  const { schema } = await formhouse.propOptions(text)
  return {
    size: pictureOf(check),
    views: SHEET.map((view) => ({ view })),
    look: (look, frame) => workshop.look(look, frame),
    says: [
      `${check.name ?? 'The piece'}: ${sizeOf(check)}`,
      ...(check.lift === undefined ? [] : [`hangs ${metres(check.lift)} above the floor`]),
      ...(check.puts?.length ? [`on it: ${check.puts.join(', ')}`] : []),
      ...(leaves.length ? [`opens: ${leaves.join(', ')}`] : []),
      optionsText(schema?.properties ?? {}),
    ],
    warnings: warningsOf(check),
  }
}

// ── What a row says ─────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What is said for all of it (the options of the request) counts where a row says nothing else. */
function wayOf(look: Look, host: Host): Way {
  const strange = Object.keys(look).find((key) => !FIELDS.includes(key))
  if (strange) throw new Error(`A picture of a piece has no "${strange}". There are: ${FIELDS.join(', ')}.`)
  const { options = {}, seed, look: colours, grey = false, high, open } = look
  const right = (is: boolean, like: string, got: unknown) => {
    if (!is) throw new Error(`${like}, not ${JSON.stringify(got)}.`)
  }
  right(isRecord(options), 'options are like {width: 1.2}', options)
  right(['undefined', 'number', 'string'].includes(typeof seed), 'seed is a whole number or a text', seed)
  right(typeof grey === 'boolean', 'grey is true or false', grey)
  right(high === undefined || (typeof high === 'number' && high > 0), 'high is the height of the room in metres', high)
  right(
    open === undefined || isOpen(open),
    'open is true, how far from 0 to 1, names like ["left door"], or each so far, like {"left door": 0.5}',
    open,
  )
  right(
    colours === undefined || typeof colours === 'string' || isRecord(colours),
    'look has values, like {wood: "#86512f"}, or is the name of a file, like "oak.look.json"',
    colours,
  )
  return {
    options: { ...(host.options as Options), ...(options as Options) },
    ...(seed !== undefined && { seed: seed as number | string }),
    ...(colours !== undefined && { look: lookOf(colours as string | Record<string, unknown>) }),
    ...(high !== undefined && { high: high as number }),
    grey: grey as boolean,
    ...(open !== undefined && open !== false && { open: open as Open }),
  }
}

const isShare = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1
const isOpen = (value: unknown) =>
  typeof value === 'boolean' ||
  isShare(value) ||
  (Array.isArray(value) && value.every((name) => typeof name === 'string')) ||
  (isRecord(value) && Object.values(value).every(isShare))

function openUp(leaves: DoorLeaf[], open: Open): void {
  const names = leaves.map(({ name }) => name!)
  if (!names.length) throw new Error('Nothing on the piece opens: no part of it has a joint.')
  const wanted = Array.isArray(open) ? open : typeof open === 'object' ? Object.keys(open) : names
  const strange = wanted.find((name) => !names.includes(name))
  if (strange !== undefined) throw new Error(`"${strange}" is nothing that opens on the piece: ${names.join(', ')}.`)
  for (const leaf of leaves) {
    if (!wanted.includes(leaf.name!)) continue
    leaf.open(typeof open === 'number' ? open : isRecord(open) ? (open[leaf.name!] as number) : 1)
  }
}

/** Its values alone are a look, too. */
const lookOf = (look: string | Record<string, unknown>) =>
  typeof look === 'string' || 'values' in look || 'kinds' in look ? look : { values: look as Options }

// ── What there is to say about it ───────────────────────────────────────────

const metres = (length: number) => `${Number(length.toFixed(3))} m`

/** Lower for what is low, higher for a lamp. From a corner even a rug needs some height. */
function pictureOf({ size = [1, 1, 1] }: Check): { width: number; height: number } {
  const [wide, deep, high] = size
  const tall = Math.min(1.25, Math.max(0.65, high / Math.max(wide, deep)))
  return { width: 480, height: Math.round(480 * tall) }
}

function sizeOf({ size = [0, 0, 0], parts = [] }: Check): string {
  const [wide, deep, high] = size.map(metres)
  return `${wide} wide, ${deep} deep, ${high} high; ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`
}

function optionsText(options: Record<string, formhouse.Option>): string {
  const all = Object.entries(options).map(([name, option]) => `${name} ${rangeOf(option)} (${option.default})`)
  return `options: ${all.join(', ') || 'none'}`
}

function rangeOf(option: formhouse.Option): string {
  if (option.type === 'boolean') return 'true or false'
  if (option.type !== 'string') {
    const { minimum, maximum, multipleOf, type } = option
    return `${minimum} to ${maximum}${multipleOf ? ` by ${multipleOf}` : type === 'integer' ? ' by 1' : ''}`
  }
  if ('enum' in option) return option.enum.join(' or ')
  return 'anyOf' in option ? `${option.anyOf[0].enum.join(' or ')} or a color` : 'a color'
}

const lineOf = ({ line, message }: formhouse.PropFault) => `${line === undefined ? '' : `line ${line}: `}${message}`

const warningsOf = ({ problems }: Check) => problems.filter(({ severity }) => severity === 'warning').map(lineOf)

function refuse({ problems, parts }: Check, { options }: Way): void {
  const errors = problems.filter(({ severity }) => severity === 'error')
  if (!errors.length && parts?.length) return
  const asked = Object.keys(options).length ? ` with ${JSON.stringify(options)}` : ''
  const lines = errors.length ? errors.map(lineOf) : ['it has no parts']
  throw new Error(`The piece${asked} has errors and is not drawn:\n${lines.map((line) => `- ${line}`).join('\n')}`)
}

// ── The picture ─────────────────────────────────────────────────────────────

const radians = (degrees: number) => (degrees * Math.PI) / 180
function viewOf({ view = 'three-quarter' }: Look): View {
  const name = String(view).trim().toLowerCase()
  // A person has a side, and it is this one.
  const found = VIEWS[name === 'side' ? 'right' : name]
  if (found) return found
  throw new Error(`"${String(view)}" is no view of a piece: ${Object.keys(VIEWS).join(', ')}.`)
}
const isStraight = ({ up = 0 }: View) => up % 90 === 0

/** Makes the piece in all its ways, and takes the pictures. */
class Workshop {
  /** The piece when a row says nothing. */
  usual!: Check
  #made = new Map<string, Promise<Made>>()
  #studio = createStudio()
  #house = formhouse.bench()
  #materials = new MaterialLibrary()
  /** Below the floor, seen from the side: what stands on it, and what goes through it. */
  #below = new Mesh(new PlaneGeometry(200, 100), new MeshBasicMaterial())

  constructor(
    private readonly text: string,
    private readonly host: Host,
  ) {
    this.#materials.setHouse(this.#house)
    this.#studio.scene.add(this.#below)
  }

  make(way: Way): Promise<Made> {
    const key = JSON.stringify(way)
    const made = this.#made.get(key) ?? this.#build(way)
    this.#made.delete(key)
    this.#made.set(key, made)
    made.catch(() => this.#made.delete(key))
    return made
  }

  async #build(way: Way): Promise<Made> {
    const { grey, look, open, ...rest } = way
    // formhouse would only warn, and draw it without.
    if (typeof look === 'string' && !(await this.host.file(look)))
      throw new Error(`There is no file "${look}" for the look: its name is relative to the piece.`)
    const read = (name: string) => this.host.file(name)
    const check = await formhouse.checkProp(this.text, { ...rest, ...(look && { look }), read })
    refuse(check, way)
    const parts = grey ? check.parts!.map((part) => ({ ...part, ...PLAIN })) : check.parts!
    const thing = { id: 'piece', type: 'custom', parts, position: [0, 0] as [number, number], rotation: 0 }
    const group = buildObject(thing, this.#materials, this.#house.scene)
    await this.#materials.loaded()
    const leaves = leavesIn(group)
    if (open !== undefined) openUp(leaves, open)
    group.updateMatrixWorld(true)
    return { check, leaves: leaves.map(({ name }) => name!), group, box: new Box3().setFromObject(group, true) }
  }

  async look(look: Look, frame: Frame): Promise<Taken> {
    const { renderer, scene, ground } = this.#studio
    assertAlive(renderer.getContext())
    const way = wayOf(look, this.host)
    const mine = await this.make(way)
    // All of the sheet have one scale, so that two of them can be compared.
    const all = []
    for (const one of frame.all) all.push({ look: one, made: await this.make(wayOf(one, this.host)) })
    const scale = REACH / Math.max(...all.map(({ made }) => radiusOf(made.box)))
    const { turn, up = 0 } = viewOf(look)
    const middle = mine.box.getCenter(new Vector3()).multiplyScalar(scale)
    const direction = directionOf({ turn, up })
    // Whoever is seen in the same manner, straight on or from a corner.
    const alike = all
      .filter((one) => isStraight(viewOf(one.look)) === isStraight(viewOf(look)))
      .map(({ look: one, made }) => ({ view: viewOf(one), box: scaled(made.box, scale) }))
    const camera = (isStraight(viewOf(look)) ? straightCamera : cornerCamera)(middle, viewOf(look), frame, alike)
    const stands = mine.check.lift === undefined
    const paper = new Color(frame.background ?? PAPER)
    this.#below.material.color.copy(paper).multiplyScalar(0.8)
    this.#below.visible = stands && up === 0
    this.#below.rotation.y = radians(turn)
    this.#below.position.set(middle.x, -50, middle.z).addScaledVector(direction, -5)
    // From above the shadow would hide where the piece ends.
    ground.visible = stands && !isStraight(viewOf(look))
    this.#studio.light(middle, radians(turn), REACH)
    mine.group.scale.setScalar(scale)
    scene.add(mine.group)
    finishPainting()
    try {
      const picture = this.#studio.draw(camera, { ...frame, background: frame.background ?? PAPER })
      return { picture, says: this.#remarks(look, way, mine.check, frame) }
    } finally {
      scene.remove(mine.group)
      await this.#tidy(Math.max(KEPT, all.length))
    }
  }

  /** Only what is not said of the piece as a whole, and once for a row. */
  #remarks(look: Look, way: Way, check: Check, { all }: Frame): string[] {
    const same = (one: Look) => JSON.stringify(wayOf(one, this.host)) === JSON.stringify(way)
    if (JSON.stringify(all.find(same)) !== JSON.stringify(look)) return []
    const warnings = warningsOf(check).filter((line) => !warningsOf(this.usual).includes(line))
    return [
      ...(sizeOf(check) === sizeOf(this.usual) ? [] : [sizeOf(check)]),
      ...warnings.map((line) => `WARNING ${line}`),
    ]
  }

  async #tidy(most: number): Promise<void> {
    for (const [key, made] of this.#made) {
      if (this.#made.size <= most) return
      this.#made.delete(key)
      const { group } = await made
      group.traverse((node) => node instanceof Mesh && node.geometry.dispose())
    }
  }
}

// ── From where ──────────────────────────────────────────────────────────────

/** What a camera has to show, or to be compared with. */
interface Seen {
  view: View
  box: Box3
}

const radiusOf = (box: Box3) => Math.max(box.getSize(new Vector3()).length() / 2, 0.001)
const scaled = ({ min, max }: Box3, by: number) =>
  new Box3(min.clone().multiplyScalar(by), max.clone().multiplyScalar(by))

/** From the piece to the camera. */
function directionOf({ turn, up = 0 }: View): Vector3 {
  const [around, above] = [radians(turn), radians(up)]
  return new Vector3(Math.sin(around) * Math.cos(above), Math.sin(above), Math.cos(around) * Math.cos(above))
}

/** Without perspective, so lengths can be compared. Those seen from a side stand on one line. */
function straightCamera(middle: Vector3, view: View, { width, height }: Frame, all: Seen[]): Camera {
  const sides = all.filter(({ view: { up = 0 } }) => up === 0)
  const low = Math.min(0, ...sides.map(({ box }) => box.min.y))
  const high = Math.max(...sides.map(({ box }) => box.max.y))
  const perPixel = all.map(({ view: { turn, up }, box }) => {
    const size = box.getSize(new Vector3())
    return Math.max((turn % 180 ? size.z : size.x) / width, (up ? size.z : high - low) / height)
  })
  const half = Math.max(...perPixel) / FILLED / 2
  const camera = new OrthographicCamera(-half * width, half * width, half * height, -half * height, 0.1, 40)
  const target = view.up ? middle : middle.clone().setY((low + high) / 2)
  // From above its front is below.
  if (view.up) camera.up.set(0, 0, -1)
  camera.position.copy(target).addScaledVector(directionOf(view), 20)
  camera.lookAt(target)
  return camera
}

/** As far away as the largest needs to be seen whole. */
function cornerCamera(middle: Vector3, view: View, { width, height }: Frame, all: Seen[]): Camera {
  const camera = new PerspectiveCamera(LENS, width / height, 0.1, 100)
  camera.position.copy(directionOf(view))
  camera.lookAt(0, 0, 0)
  const back = camera.quaternion.clone().invert()
  const tall = Math.tan(radians(LENS / 2)) * FILLED
  const away = all.flatMap(({ box }) => {
    const [centre, { x, y, z }] = [box.getCenter(new Vector3()), box.max]
    return [x, 2 * centre.x - x].flatMap((x) =>
      [y, 2 * centre.y - y].flatMap((y) =>
        [z, 2 * centre.z - z].map((z) => {
          const corner = new Vector3(x, y, z).sub(centre).applyQuaternion(back)
          return corner.z + Math.max(Math.abs(corner.y) / tall, Math.abs(corner.x) / (tall * camera.aspect))
        }),
      ),
    )
  })
  const far = Math.max(...away)
  // In a narrow picture it stands far away.
  camera.far = far + REACH * 4
  camera.updateProjectionMatrix()
  camera.position.multiplyScalar(far).add(middle)
  return camera
}
