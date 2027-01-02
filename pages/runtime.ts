/** The page's side of formshot, in every page: calls the entry's `build`, and puts the pictures of a scene on one sheet. */
import type { ClipPlan } from '../src/clip.js'
import type { Build, Built, Frame, Look } from '../src/contract.js'
import type { Failure, Film, PageApi, Sheet, Summary } from '../src/scene.js'
import type { Plan } from '../src/sheet.js'
import { breathe } from './breathe.js'
import { drawingOf, laidOver } from './over.js'

type Entry = { build?: Build }

const PAPER = '#ffffff'
/** `FILM` in `src/bundle.ts`. */
const FILM = '/-/film.js'

/** Mistakes of code, which no change of the input puts right. An `Error` or one of a library's own is a message for the caller. */
const BUGS = [TypeError, RangeError, ReferenceError, SyntaxError, DOMException]

function failure(error: unknown): Failure {
  const bug = !(error instanceof Error) || BUGS.some((one) => error instanceof one)
  if (!bug) return { failure: error.message, bug }
  return {
    failure: error instanceof Error && error.stack ? error.stack.split('\n').slice(0, 6).join('\n') : String(error),
    bug,
  }
}

/** A file outside the folder a page may read: `name` tells an entry that the caller has to hear of it. */
class Refused extends Error {
  override name = 'Refused'
}

async function file(name: string): Promise<Uint8Array | null> {
  const answer = await fetch(`/-/file?name=${encodeURIComponent(name)}`)
  if (answer.status === 204) return null
  if (answer.status === 403) throw new Refused(await answer.text())
  if (!answer.ok) throw new Error(await answer.text())
  return new Uint8Array(await answer.arrayBuffer())
}

async function photograph({ width, height }: { width: number; height: number }): Promise<ImageBitmap> {
  const answer = await fetch(`/-/photograph?width=${width}&height=${height}`)
  if (!answer.ok)
    throw new RangeError(`The page could not be photographed (${width} x ${height}, HTTP ${answer.status}).`)
  return createImageBitmap(await answer.blob())
}

/** What draws here, as WebGL names it. */
function rendererName(): string | null {
  const gl = document.createElement('canvas').getContext('webgl2')
  const info = gl?.getExtension('WEBGL_debug_renderer_info')
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return name
}

/** Errors nobody caught, with when they came. */
const errors: { error: unknown; at: number }[] = []
const note = (error: unknown) => errors.push({ error, at: performance.now() })
window.addEventListener('error', (event) => note(event.error ?? event.message))
window.addEventListener('unhandledrejection', (event) => note(event.reason))

/** A page that only draws says so by `window.ready = true`. After an error it has two more seconds for it. */
async function drawn(): Promise<void> {
  while ((window as unknown as { ready?: unknown }).ready !== true) {
    const [first] = errors
    if (first && performance.now() > first.at + 2000) {
      const message = first.error instanceof Error ? first.error.stack : String(first.error)
      throw new Error(`The page failed before it set \`window.ready = true\`: ${message}`)
    }
    await new Promise((done) => setTimeout(done, 10))
  }
}

type Pen = CanvasRenderingContext2D

function paper(width: number, height: number, background = PAPER): Pen {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const pen = canvas.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  pen.fillStyle = background
  pen.fillRect(0, 0, width, height)
  return pen
}

/** A line of text under a picture that ends at `y`. */
function write(pen: Pen, text: string, { x, y, width, line }: { x: number; y: number; width: number; line: number }) {
  pen.fillStyle = PAPER
  pen.fillRect(x, y, width, line)
  pen.fillStyle = '#333'
  pen.font = '14px sans-serif'
  pen.fillText(text, x + 8, y + 16, width - 12)
}

/** `looks`: for each cell its own. */
async function paint(pen: Pen, built: Built, plan: Plan, looks: Look[], frame: (cell: number) => Partial<Frame>) {
  const { width, height } = plan.size
  const drawing = plan.over && (await drawingOf(plan.over))
  const pictures: (Sheet['pictures'][number] & { dark: boolean })[] = []
  for (const [i, { label, x, y }] of plan.cells.entries()) {
    const began = performance.now()
    const given = { width, height, all: looks, ...(plan.background && { background: plan.background }), ...frame(i) }
    const { picture, says = [], missing = [], dark = false } = await built.look(looks[i]!, given)
    const over = drawing && laidOver(picture, drawing, plan.over!.name, plan.size, plan.background)
    pen.drawImage(over?.picture ?? picture, x, y, width, height)
    if (plan.line) write(pen, label, { x, y: y + height, width, line: plan.line })
    pictures.push({
      seconds: (performance.now() - began) / 1000,
      says: over ? [...says, over.says] : says,
      missing,
      dark,
    })
  }
  return pictures
}

async function sheet(built: Built, plan: Plan): Promise<Sheet> {
  const pen = paper(plan.width, plan.height, plan.background)
  const looks = plan.cells.map(({ look }) => look)
  const painted = await paint(pen, built, plan, looks, () => ({}))
  const pictures = painted.map(({ dark, ...one }) => (dark ? { ...one, says: [...one.says, 'nearly black'] } : one))
  return { png: await base64(await pngOf(pen.canvas)), pictures }
}

/** The clip that is being drawn, and the one that is done. */
let filming: AbortController | undefined
let video: Blob | undefined

async function clip(built: Built, plan: ClipPlan): Promise<Film> {
  filming = new AbortController()
  const { signal } = filming
  video = undefined
  const { sheet, from, fps, frames, stills } = plan
  const times = { drawing: 0, encoding: 0 }
  // Not by its name: the bundler would put it into every page.
  const address = FILM
  const { openFilm } = (await import(address)) as typeof import('./film.js')
  const film = await openFilm({ width: sheet.width, height: sheet.height, fps }, plan.format)
  try {
    const pen = paper(sheet.width, sheet.height)
    const still = paper(stills.width, stills.height)
    // Every frame's looks are known from the start: what moves can be shown at one scale.
    const looks = Array.from({ length: frames }, (_, i) =>
      sheet.cells.map(({ look }) => ({ ...look, at: from + i / fps })),
    )
    const all = looks.flat()
    const runs = sheet.cells.map((_, cell) => ({ fps, signal, looks: looks.map((one) => one[cell]!) }))
    const pictures: Sheet['pictures'] = sheet.cells.map(() => ({ seconds: 0, says: [], missing: [] }))
    const dark: [number, number][] = []
    for (let i = 0; i < frames; i++) {
      const began = performance.now()
      // A picture may be clear in places: the frame before would show through. A video has no clear background, either.
      for (const colour of [PAPER, sheet.background ?? PAPER]) {
        pen.fillStyle = colour
        pen.fillRect(0, 0, sheet.width, sheet.height)
      }
      const drawn = await paint(pen, built, sheet, looks[i]!, (cell) => ({ all, clip: { ...runs[cell]!, at: i } }))
      for (const { label, x, y } of stills.cells.filter(({ frame }) => frame === i)) {
        still.drawImage(pen.canvas, x, y, stills.size.width, stills.size.height)
        write(still, label, { x, y: y + stills.size.height, width: stills.size.width, line: stills.line })
      }
      const done = performance.now()
      await film.add(pen.canvas, i)
      times.drawing += done - began
      times.encoding += performance.now() - done
      if (drawn.some((one) => one.dark)) lengthen(dark, from + i / fps, from + (i + 1) / fps)
      drawn.forEach((one, cell) => tell(pictures[cell]!, one, i === 0))
      await breathe()
      signal.throwIfAborted()
    }
    const last = performance.now()
    const file = await film.finish()
    times.encoding += performance.now() - last
    const { format, codec } = film
    const png = await base64(await pngOf(still.canvas))
    // Kept only for somebody who will take it: `stop` may have come while it was finished.
    signal.throwIfAborted()
    video = file
    return {
      ...{ png, pictures, format, codec, bytes: file.size, ...(dark.length && { dark }) },
      seconds: { drawing: times.drawing / 1000, encoding: times.encoding / 1000 },
    }
  } catch (error) {
    await film.cancel().catch(() => {})
    throw error
  }
}

/** The stretch that ends where this frame begins goes on, else a new one begins. */
function lengthen(stretches: [number, number][], from: number, to: number): void {
  const last = stretches.at(-1)
  if (last && from - last[1] < 1e-6) last[1] = to
  else stretches.push([from, to])
}

/** What the first frame says, and what is missing in any: a line that counts along would come with every frame. */
function tell(to: Sheet['pictures'][number], { seconds, says, missing }: Sheet['pictures'][number], first: boolean) {
  to.seconds += seconds
  if (first) to.says = says
  for (const line of missing) if (to.missing.length < 5 && !to.missing.includes(line)) to.missing.push(line)
}

async function pngOf(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  if (!blob) throw new RangeError('The sheet can not be written as a PNG')
  return blob
}

async function base64(blob: Blob): Promise<string> {
  const reader = new FileReader()
  await new Promise((done) => {
    reader.onload = done
    reader.readAsDataURL(blob)
  })
  return String(reader.result).split(',')[1] ?? ''
}

export function begin(load: () => Promise<unknown>): void {
  let built: Built | undefined
  // It begins at once, as any script of a page; `build` hears how that went.
  const entry = load() as Promise<Entry>
  entry.catch(() => {})
  const api: PageApi = {
    async build(input, options) {
      try {
        const { build } = await entry
        if (typeof build === 'function') built = await build(input, { options, file, photograph })
        else await drawn()
        const { says = [], warnings = [], rows = [{}], moves = false, lasts, size, views } = built ?? {}
        const knows = {
          looks: built !== undefined,
          moves,
          lasts: lasts !== undefined,
          ...(size && { size }),
          ...(views && { views }),
        }
        const summary: Summary = { ...knows, renderer: rendererName(), says, warnings, rows }
        return summary
      } catch (error) {
        return failure(error)
      }
    },
    async lasts(looks) {
      try {
        const all = []
        for (const look of looks) all.push(await built!.lasts!(look))
        return all
      } catch (error) {
        return failure(error)
      }
    },
    async take(plan) {
      try {
        return await sheet(built!, plan)
      } catch (error) {
        return failure(error)
      }
    },
    async clip(plan) {
      try {
        return await clip(built!, plan)
      } catch (error) {
        return failure(error)
      }
    },
    piece: async (from, to) => (video ? base64(video.slice(from, to)) : null),
    stop() {
      filming?.abort(new Error('Nobody waits for this clip any more.'))
      video = undefined
    },
  }
  Object.assign(window, { formshot: api })
}
