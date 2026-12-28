/**
 * formmotion's own files, a drawing as data or a clip as a program: made into the SVG or the page here, then drawn as those
 * are. The library is from the folder that the job names; it runs the programs in them in its own sandbox.
 */
import { clipProgram, compile, drawingOf, framesOf, pageOf } from 'formmotion'
import type { Build, Host } from '../src/contract.js'
import { build as buildSvg, type Source } from './svg.js'

export const build: Build = async (input, host) => {
  const { name, text } = input as Partial<Source>
  if (name === undefined || text === undefined)
    throw new Error('formmotion needs a file: x.draw.yaml, x.draw.ts or x.clip.js. Its ending says what it is.')
  const given = { name, text }
  const { made, warnings } = await (/\.clip\.\w+$/i.test(name) ? clipIn(given) : drawingIn(given, host)).catch(
    (error: Error & { line?: number }) => {
      throw new Error(`${name}${error.line ? `:${error.line}` : ''}: ${error.message}`)
    },
  )
  const built = await buildSvg({ name, text: made }, host)
  return { ...built, warnings: [...warnings, ...(built.warnings ?? [])] }
}

type Given = Required<Source>

async function clipIn(given: Given) {
  const program = await clipProgram(given)
  return { made: pageOf(program.clip, await framesOf(program), given.name), warnings: [] }
}

async function drawingIn(given: Given, host: Host) {
  const { svg, errors, warnings } = compile(await dataOf(given, host))
  if (!svg || errors.length) throw new Error(errors.join('\n') || 'nothing came out of it')
  return { made: svg, warnings }
}

/** A kind may be in `kinds/` beside the drawing. Which one is only known once it is asked for, and a file takes a moment. */
async function dataOf(given: Given, host: Host): Promise<unknown> {
  const own = new Map<string, string | undefined>()
  for (;;) {
    let missing: string | undefined
    const kind = (name: string) => {
      if (!own.has(name)) missing = name
      return own.get(name)
    }
    const [data] = await Promise.allSettled([drawingOf(given, { kind })])
    if (missing === undefined) {
      if (data!.status === 'rejected') throw data!.reason
      return data!.value
    }
    const file = await host.file(`kinds/${missing}.kind.ts`)
    own.set(missing, file ? new TextDecoder().decode(file) : undefined)
  }
}
