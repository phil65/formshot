/** The page's side of formshot, in every page: calls the entry's `build`, and puts the pictures of a scene on one sheet. */
import type { Build, Built } from '../src/contract.js'
import type { Failure, PageApi, Sheet, Summary } from '../src/scene.js'
import type { Plan } from '../src/sheet.js'

type Entry = { build?: Build }

const PAPER = '#ffffff'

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

async function sheet(built: Built, plan: Plan): Promise<Sheet> {
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  const pen = canvas.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  pen.fillStyle = plan.background ?? PAPER
  pen.fillRect(0, 0, plan.width, plan.height)
  const { width, height } = plan.size
  const all = plan.cells.map(({ look }) => look)
  const pictures: Sheet['pictures'] = []
  for (const { look, label, x, y } of plan.cells) {
    const began = performance.now()
    const frame = { width, height, all, ...(plan.background && { background: plan.background }) }
    const { picture, says = [], missing = [] } = await built.look(look, frame)
    pen.drawImage(picture, x, y, width, height)
    if (plan.line) {
      pen.fillStyle = PAPER
      pen.fillRect(x, y + height, width, plan.line)
      pen.fillStyle = '#333'
      pen.font = '14px sans-serif'
      pen.fillText(label, x + 8, y + height + 16, width - 12)
    }
    pictures.push({ seconds: (performance.now() - began) / 1000, says, missing })
  }
  return { png: await base64(canvas), pictures }
}

async function base64(canvas: HTMLCanvasElement): Promise<string> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  if (!blob) throw new RangeError('The sheet can not be written as a PNG')
  const reader = new FileReader()
  await new Promise((done) => {
    reader.onload = done
    reader.readAsDataURL(blob)
  })
  return String(reader.result).split(',')[1]!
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
        if (typeof build === 'function') built = await build(input, { options, file })
        else await drawn()
        const { says = [], warnings = [], rows = [{}] } = built ?? {}
        const summary: Summary = { looks: built !== undefined, renderer: rendererName(), says, warnings, rows }
        return summary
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
  }
  Object.assign(window, { formshot: api })
}
